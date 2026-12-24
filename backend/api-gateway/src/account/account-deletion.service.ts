import { HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { SessionCheckService } from 'src/roles/session-check.service';
import { ErasureJournal } from 'src/retention/erasure-journal';
import { FormerEmailsService } from './former-emails.service';

/**
 * Deletes an account in every service that holds something of it: asked by
 * its owner through the link, or by the daily retention job.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    @Inject('AUTH_SERVICE') private readonly auth: ClientProxy,
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('REPAIR_MONITOR_SERVICE') private readonly repairMonitor: ClientProxy,
    @Inject('DEVICES_SERVICE') private readonly devices: ClientProxy,
    @Inject('REPAIRERS_SERVICE') private readonly repairers: ClientProxy,
    @Inject('API_CATALOG_SERVICE') private readonly apiCatalog: ClientProxy,
    @Inject('NOTIFICATIONS_SERVICE') private readonly notifications: ClientProxy,
    private readonly files: DeletedFilesService,
    private readonly sessions: SessionCheckService,
    private readonly journal: ErasureJournal,
    private readonly formerEmails: FormerEmailsService,
  ) {}

  async delete(userId: number, email: string): Promise<{ filesLeft: number }> {
    // First: a deletion stopped halfway is then finished by the next night.
    const account = await this.ask('account', this.users, 'find_user_by_id', userId);
    if (account) await this.journal.record({ account: userId, created: account.created_at });
    await this.ask('sessions', this.users, 'account_end_sessions', { userId });
    this.sessions.forget(userId);
    // Two services know the account by its address, and by the current one only.
    await this.step('former addresses', () => this.formerEmails.carry(userId));
    await this.ask('applications', this.auth, 'account_forget', { userId });
    const { storageKeys } = await this.ask('devices', this.ownership, 'account_forget', {
      userId,
      email,
    });
    const { filesLeft } = await this.files.delete(storageKeys);
    await this.ask('repair journeys', this.repairMonitor, 'account_forget', { userId });
    await this.ask('catalogue', this.devices, 'account_forget', { userId });
    await this.ask('repairers', this.repairers, 'account_forget', { userId });
    await this.ask('API catalogue', this.apiCatalog, 'account_forget', { userId });
    await this.ask('tutorial alerts', this.notifications, 'account_forget', { email });
    await this.ask('account', this.users, 'account_forget', { userId });
    this.sessions.forget(userId);
    this.logger.log('Account deleted', {
      event: 'account_deleted',
      category: 'account',
      userId,
      filesLeft,
    });
    return { filesLeft };
  }

  private ask(name: string, client: ClientProxy, cmd: string, payload: unknown): Promise<any> {
    return this.step(name, () => firstValueFrom(client.send({ cmd }, payload)));
  }

  /** One step of a deletion: what is done stays done, the link finishes it. */
  private async step<T>(name: string, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      this.logger.error(`Account deletion stopped at ${name}`, error?.stack);
      throw new HttpException(
        `Deletion stopped at ${name}: ${error?.message ?? 'unknown error'}. ` +
          'What was done stays done; follow the link again to finish.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
