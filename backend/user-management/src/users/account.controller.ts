import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { AccountService } from './account.service';
import { rpc } from '../organizations/organizations.controller';

type Mine = { userId: number };

/** A signed-in user's own account, over TCP, for the gateway's account routes. */
@Controller()
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @MessagePattern({ cmd: 'account_change_password' })
  changePassword(@Payload() d: Mine & { current: string; next: string }) {
    return rpc(async () => {
      await this.account.changePassword(d.userId, d.current, d.next);
      return { success: true };
    });
  }

  @MessagePattern({ cmd: 'account_request_email_change' })
  requestEmailChange(
    @Payload() d: Mine & { email: string; password: string; locale?: string },
  ) {
    return rpc(() =>
      this.account.requestEmailChange(d.userId, d.email, d.password, d.locale),
    );
  }

  @MessagePattern({ cmd: 'account_confirm_email_change' })
  confirmEmailChange(@Payload() d: { token: string }) {
    return rpc(() => this.account.confirmEmailChange(d.token));
  }

  @MessagePattern({ cmd: 'account_former_emails' })
  formerEmails(@Payload() d: Partial<Mine>) {
    return rpc(() => this.account.formerEmails(d?.userId));
  }

  @MessagePattern({ cmd: 'account_former_emails_carried' })
  formerEmailsCarried(@Payload() d: Mine & { former: string[] }) {
    return rpc(async () => {
      await this.account.formerEmailsCarried(d.userId, d.former);
      return { success: true };
    });
  }

  @MessagePattern({ cmd: 'account_request_deletion' })
  requestDeletion(@Payload() d: Mine & { locale?: string }) {
    return rpc(() => this.account.requestDeletion(d.userId, d.locale));
  }

  @MessagePattern({ cmd: 'account_deletion_target' })
  deletionTarget(@Payload() d: { token: string }) {
    return rpc(() => this.account.deletionTarget(d.token));
  }

  @MessagePattern({ cmd: 'account_end_sessions' })
  endSessions(@Payload() d: Mine) {
    return rpc(async () => {
      await this.account.endSessions(d.userId);
      return { success: true };
    });
  }

  @MessagePattern({ cmd: 'account_sessions' })
  sessions(@Payload() d: Mine) {
    return rpc(() => this.account.sessions(d.userId));
  }

  @MessagePattern({ cmd: 'account_forget' })
  forget(@Payload() d: Mine) {
    return rpc(async () => {
      await this.account.forget(d.userId);
      return { success: true };
    });
  }

  @MessagePattern({ cmd: 'account_export' })
  export(@Payload() d: Mine) {
    return rpc(() => this.account.export(d.userId));
  }
}
