import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { Cron } from '@nestjs/schedule';
import { firstValueFrom } from 'rxjs';
import * as fs from 'fs';
import * as path from 'path';
import { AccountDeletionService } from 'src/account/account-deletion.service';

type Due = { userId: number; email: string; reason: 'unconfirmed' | 'inactive' };

export type RetentionReport = {
  dryRun: boolean;
  /** Rows erased or emptied, per service and rule; counted only in a trial. */
  erased: Record<string, Record<string, number>>;
  accounts: { unconfirmed: number; inactive: number; deleted: number; failed: number };
  identificationPhotos: number;
  /** Services that did not answer: tried again the next night. */
  failed: string[];
};

/**
 * Erases what the privacy policy says is kept no longer, every night. Until
 * RETENTION_DELETE is 'true' it only counts (docs/OPERATIONS.md, Retention).
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);
  private readonly services: [string, ClientProxy][];
  private running = false;

  constructor(
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    @Inject('AUTH_SERVICE') auth: ClientProxy,
    @Inject('OWNERSHIP_SERVICE') ownership: ClientProxy,
    @Inject('REPAIR_MONITOR_SERVICE') repairMonitor: ClientProxy,
    @Inject('NOTIFICATIONS_SERVICE') notifications: ClientProxy,
    @Inject('REPAIRERS_SERVICE') repairers: ClientProxy,
    @Inject('SURVEYS_SERVICE') surveys: ClientProxy,
    private readonly deletion: AccountDeletionService,
    private readonly config: ConfigService,
  ) {
    this.services = [
      ['accounts', users],
      ['applications', auth],
      ['devices', ownership],
      ['repair journeys', repairMonitor],
      ['tutorial alerts', notifications],
      ['repairers', repairers],
      ['surveys', surveys],
    ];
  }

  @Cron('0 3 * * *')
  async nightly(): Promise<void> {
    try {
      await this.run(this.config.get<string>('RETENTION_DELETE') !== 'true');
    } catch (error) {
      this.logger.error('Retention did not run', error?.stack);
    }
  }

  async run(dryRun: boolean): Promise<RetentionReport> {
    if (this.running) throw new ConflictException('RETENTION_RUNNING');
    this.running = true;
    try {
      const report: RetentionReport = {
        dryRun,
        erased: {},
        accounts: { unconfirmed: 0, inactive: 0, deleted: 0, failed: 0 },
        identificationPhotos: 0,
        failed: [],
      };
      for (const [name, client] of this.services) {
        try {
          report.erased[name] = await firstValueFrom(client.send({ cmd: 'retention_purge' }, { dryRun }));
        } catch (error) {
          report.failed.push(name);
          this.logger.error(`Retention failed in ${name}`, error?.stack);
        }
      }
      await this.deleteDueAccounts(dryRun, report);
      report.identificationPhotos = await this.identificationPhotos(dryRun);
      // Counts only: nothing here names a person.
      this.logger.log('Retention done', { event: 'retention', category: 'retention', ...report });
      return report;
    } finally {
      this.running = false;
    }
  }

  private async deleteDueAccounts(dryRun: boolean, report: RetentionReport): Promise<void> {
    let due: Due[];
    try {
      due = await firstValueFrom(this.users.send({ cmd: 'retention_due_accounts' }, {}));
    } catch (error) {
      report.failed.push('due accounts');
      this.logger.error('Retention could not list the accounts due', error?.stack);
      return;
    }
    for (const account of due) {
      report.accounts[account.reason] += 1;
      if (dryRun) continue;
      try {
        await this.deletion.delete(account.userId, account.email);
        report.accounts.deleted += 1;
      } catch {
        // Logged by the deletion, at the step it stopped; finished the next night.
        report.accounts.failed += 1;
      }
    }
  }

  /** Photos of the former identification, kept by nothing since. */
  private async identificationPhotos(dryRun: boolean): Promise<number> {
    if (this.config.get<string>('STORAGE_PROVIDER', 's3') !== 'local') return 0;
    const folder = path.join(
      this.config.get<string>('LOCAL_STORAGE_PATH', '/app/uploads'),
      'identification',
    );
    const entries = await fs.promises
      .readdir(folder, { recursive: true, withFileTypes: true })
      .catch((): fs.Dirent[] => []);
    const files = entries.filter((entry) => entry.isFile()).length;
    if (!dryRun && entries.length) await fs.promises.rm(folder, { recursive: true, force: true });
    return files;
  }
}
