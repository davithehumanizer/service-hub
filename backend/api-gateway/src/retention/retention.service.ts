import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import { Cron } from '@nestjs/schedule';
import { firstValueFrom } from 'rxjs';
import * as fs from 'fs';
import * as path from 'path';
import { AccountDeletionService } from 'src/account/account-deletion.service';
import { FormerEmailsService } from 'src/account/former-emails.service';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { carriesMetadata, imageTypeOf, withoutMetadata } from 'src/storage/without-metadata';
import { Erasure, ErasureJournal } from './erasure-journal';

/** Sees a repairer whatever its state. */
const ADMIN = { created_by: null, is_demo: false, admin: true };

type Due = { userId: number; email: string; reason: 'unconfirmed' | 'inactive' };

export type RetentionReport = {
  dryRun: boolean;
  /** Rows erased or emptied, per service and rule; counted only in a trial. */
  erased: Record<string, Record<string, number>>;
  accounts: { unconfirmed: number; inactive: number; deleted: number; failed: number };
  /** Erased on request, then brought back by a restored dump, or stopped halfway. */
  erasuresRedone: number;
  identificationPhotos: number;
  /** Stored before uploads lost their metadata, or put there by hand. */
  photosWithMetadata: number;
  /** What could not be done: tried again the next night. */
  failed: string[];
};

/**
 * Erases what the privacy policy says is kept no longer, every night. Until
 * RETENTION_DELETE is 'true' it only counts (docs/OPERATIONS.md, Retention),
 * but what someone asked for is finished either way.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);
  private readonly services: [string, ClientProxy][];
  private running = false;

  constructor(
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    @Inject('AUTH_SERVICE') auth: ClientProxy,
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('REPAIR_MONITOR_SERVICE') private readonly repairMonitor: ClientProxy,
    @Inject('NOTIFICATIONS_SERVICE') notifications: ClientProxy,
    @Inject('REPAIRERS_SERVICE') private readonly repairers: ClientProxy,
    @Inject('SURVEYS_SERVICE') surveys: ClientProxy,
    private readonly deletion: AccountDeletionService,
    private readonly config: ConfigService,
    private readonly journal: ErasureJournal,
    private readonly formerEmails: FormerEmailsService,
    private readonly files: DeletedFilesService,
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
      await this.run(this.config.get<string>('RETENTION_DELETE') !== 'true', true);
    } catch (error) {
      this.logger.error('Retention did not run', error?.stack);
    }
  }

  /** `finish`: also what was asked for and stopped halfway, even in a trial. */
  async run(dryRun: boolean, finish = !dryRun): Promise<RetentionReport> {
    if (this.running) throw new ConflictException('RETENTION_RUNNING');
    this.running = true;
    try {
      const report: RetentionReport = {
        dryRun,
        erased: {},
        accounts: { unconfirmed: 0, inactive: 0, deleted: 0, failed: 0 },
        erasuresRedone: 0,
        identificationPhotos: 0,
        photosWithMetadata: 0,
        failed: [],
      };
      // Before anything is deleted: a deletion looks for the current address.
      if (finish) await this.attempt('changes of address', report, () => this.formerEmails.carry());
      for (const [name, client] of this.services) {
        try {
          report.erased[name] = await firstValueFrom(client.send({ cmd: 'retention_purge' }, { dryRun }));
        } catch (error) {
          report.failed.push(name);
          this.logger.error(`Retention failed in ${name}`, error?.stack);
        }
      }
      await this.deleteDueAccounts(dryRun, report);
      await this.redoErasures(finish, report);
      report.identificationPhotos = await this.identificationPhotos(dryRun);
      report.photosWithMetadata = await this.photosWithMetadata(dryRun);
      if (finish) {
        await this.attempt('deleted files', report, async () => {
          const { filesLeft } = await this.files.finish();
          if (filesLeft) throw new Error(`${filesLeft} left`);
        });
      }
      // Counts only: nothing here names a person.
      this.logger.log('Retention done', { event: 'retention', category: 'retention', ...report });
      return report;
    } finally {
      this.running = false;
    }
  }

  private async attempt(name: string, report: RetentionReport, work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      report.failed.push(name);
      this.logger.error(`Retention could not finish the ${name}`, error?.stack);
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

  /**
   * What was erased on request and is there still, stopped halfway, or again,
   * after a dump was restored. Only counted without `finish`.
   */
  private async redoErasures(finish: boolean, report: RetentionReport): Promise<void> {
    for (const erasure of await this.journal.recent(finish)) {
      try {
        const eraseAgain = await this.stillThere(erasure);
        if (!eraseAgain) continue;
        report.erasuresRedone += 1;
        if (finish) await eraseAgain();
      } catch (error) {
        if (!report.failed.includes('erasures')) report.failed.push('erasures');
        this.logger.error('An erasure could not be done again', error?.stack);
      }
    }
  }

  /** How to erase it again, or null when it is gone. */
  private async stillThere(erasure: Erasure): Promise<(() => Promise<unknown>) | null> {
    const ask = (client: ClientProxy, cmd: string, payload: unknown): Promise<any> =>
      firstValueFrom(client.send({ cmd }, payload));

    if ('account' in erasure) {
      const user = await ask(this.users, 'find_user_by_id', erasure.account);
      // The same account, not one given its number since.
      if (!user || user.created_at !== erasure.created) return null;
      return () => this.deletion.delete(user.id, user.email);
    }
    if ('device' in erasure) {
      const id = erasure.device;
      const { found } = await ask(this.ownership, 'tracking_forget_device', { id, check: true });
      if (!found) return null;
      return async () => {
        const { storageKeys } = await ask(this.ownership, 'tracking_forget_device', { id });
        await this.files.delete(storageKeys);
      };
    }
    if ('journey' in erasure) {
      const id = erasure.journey;
      const { found } = await ask(this.repairMonitor, 'forget_repair_journey', { id, check: true });
      if (!found) return null;
      return async () => {
        const { storageKeys } = await ask(this.ownership, 'tracking_forget_journey', { journeyId: id });
        await this.files.delete(storageKeys);
        await ask(this.repairMonitor, 'forget_repair_journey', { id });
      };
    }
    const id = erasure.repairer;
    const page = await ask(this.repairers, 'get_repairer', { id, viewer: ADMIN }).catch((error) => {
      // Any other answer says nothing of the page: tried again.
      if (/not found/i.test(error?.message)) return null;
      throw error;
    });
    return page && (() => ask(this.repairers, 'delete_repairer', { id, exclude: true }));
  }

  /** Takes out of stored images where they were taken, and with what. */
  private async photosWithMetadata(dryRun: boolean): Promise<number> {
    if (this.config.get<string>('STORAGE_PROVIDER', 's3') !== 'local') return 0;
    const root = this.config.get<string>('LOCAL_STORAGE_PATH', '/app/uploads');
    const entries = await fs.promises
      .readdir(root, { recursive: true, withFileTypes: true })
      .catch((): fs.Dirent[] => []);
    let found = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      if (!(await carriesMetadata(file))) continue;
      found += 1;
      if (dryRun) continue;
      // Beside, then in its place: a stop halfway must not cost the photo.
      const part = `${file}.part`;
      try {
        const stripped = await withoutMetadata(await fs.promises.readFile(file), imageTypeOf(file));
        await fs.promises.writeFile(part, stripped);
        await fs.promises.rename(part, file);
      } catch (error) {
        await fs.promises.rm(part, { force: true }).catch(() => undefined);
        this.logger.error(`Metadata left in ${file}`, error?.stack);
      }
    }
    return found;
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
