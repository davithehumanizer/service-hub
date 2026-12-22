import { HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { StorageService } from 'src/storage/storage.service';
import { SessionCheckService } from 'src/roles/session-check.service';
import { ErasureJournal } from 'src/retention/erasure-journal';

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
    private readonly storage: StorageService,
    private readonly sessions: SessionCheckService,
    private readonly journal: ErasureJournal,
  ) {}

  async delete(userId: number, email: string): Promise<{ filesLeft: number }> {
    // First: a deletion stopped halfway is then finished by the next night.
    const account = await this.step('account', this.users, 'find_user_by_id', userId);
    if (account) await this.journal.record({ account: userId, created: account.created_at });
    await this.step('sessions', this.users, 'account_end_sessions', { userId });
    this.sessions.forget(userId);
    await this.step('applications', this.auth, 'account_forget', { userId });
    const { storageKeys } = await this.step('devices', this.ownership, 'account_forget', {
      userId,
      email,
    });
    let filesLeft = 0;
    for (const key of storageKeys as string[]) {
      try {
        await this.storage.deleteFile(key);
      } catch (error) {
        filesLeft += 1;
        this.logger.error(`File not deleted: ${key}`, error?.stack);
      }
    }
    await this.step('repair journeys', this.repairMonitor, 'account_forget', { userId });
    await this.step('catalogue', this.devices, 'account_forget', { userId });
    await this.step('repairers', this.repairers, 'account_forget', { userId });
    await this.step('API catalogue', this.apiCatalog, 'account_forget', { userId });
    await this.step('tutorial alerts', this.notifications, 'account_forget', { email });
    await this.step('account', this.users, 'account_forget', { userId });
    this.sessions.forget(userId);
    this.logger.log('Account deleted', {
      event: 'account_deleted',
      category: 'account',
      userId,
      filesLeft,
    });
    return { filesLeft };
  }

  /** One step of a deletion: what is done stays done, the link finishes it. */
  private async step(name: string, client: ClientProxy, cmd: string, payload: unknown): Promise<any> {
    try {
      return await firstValueFrom(client.send({ cmd }, payload));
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
