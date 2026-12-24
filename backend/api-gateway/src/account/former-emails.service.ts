import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';

type FormerEmails = { userId: number; email: string; former: string[] };

/**
 * After a change of address, moves what the other services hold under the
 * former one: otherwise neither an export nor a deletion would find it.
 * user-management keeps the former address until it is done.
 */
@Injectable()
export class FormerEmailsService {
  private readonly logger = new Logger(FormerEmailsService.name);

  constructor(
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('NOTIFICATIONS_SERVICE') private readonly notifications: ClientProxy,
  ) {}

  /** One account's, or everyone's. Throws once all were tried, if one could not be. */
  async carry(userId?: number): Promise<void> {
    const accounts = await this.ask<FormerEmails[]>(this.users, 'account_former_emails', {
      userId,
    });
    let failure: Error | null = null;
    for (const { userId: id, email, former } of accounts) {
      try {
        for (const from of former) {
          await this.ask(this.ownership, 'account_email_changed', { from, to: email });
          await this.ask(this.notifications, 'account_email_changed', { from, to: email });
        }
        await this.ask(this.users, 'account_former_emails_carried', { userId: id, former });
      } catch (error) {
        failure = error as Error;
        this.logger.error(`Email change of account ${id} not carried yet`, failure?.stack);
      }
    }
    if (failure) throw failure;
  }

  private ask<T>(client: ClientProxy, cmd: string, payload: object): Promise<T> {
    return firstValueFrom(client.send<T>({ cmd }, payload));
  }
}
