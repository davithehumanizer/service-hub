import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { AccountDataService } from './account-data.service';
import { rpc } from './tracking-devices.controller';
import type { Actor } from './actor';

type Account = { userId: number; email?: string | null };

/** A user's devices for their export and deletions, over TCP. */
@Controller()
export class AccountDataController {
  constructor(private readonly data: AccountDataService) {}

  @MessagePattern({ cmd: 'tracking_delete_device' })
  deleteDevice(@Payload() { code, actor }: { code: string; actor: Actor }) {
    return rpc(() => this.data.deleteDevice(code, actor));
  }

  @MessagePattern({ cmd: 'tracking_forget_device' })
  forgetDevice(@Payload() { id, check }: { id: string; check?: boolean }) {
    return rpc(() => this.data.forgetDevice(id, check === true));
  }

  @MessagePattern({ cmd: 'tracking_forget_journey' })
  forgetJourney(@Payload() { journeyId }: { journeyId: string }) {
    return rpc(() => this.data.forgetJourney(journeyId));
  }

  @MessagePattern({ cmd: 'deleted_files' })
  deletedFiles() {
    return rpc(() => this.data.deletedFiles());
  }

  @MessagePattern({ cmd: 'deleted_files_done' })
  deletedFilesDone(@Payload() { storageKeys }: { storageKeys: string[] }) {
    return rpc(() => this.data.deletedFilesDone(storageKeys));
  }

  /** The gateway's daily erasure: counts only, unless `dryRun` is false. */
  @MessagePattern({ cmd: 'retention_purge' })
  retention(@Payload() data: { dryRun?: boolean }) {
    return rpc(() => this.data.retention(data?.dryRun !== false));
  }

  @MessagePattern({ cmd: 'account_forget' })
  forget(@Payload() { userId, email }: Account) {
    return rpc(() => this.data.forget(userId, email));
  }

  @MessagePattern({ cmd: 'account_email_changed' })
  emailChanged(@Payload() { from, to }: { from: string; to: string }) {
    return rpc(() => this.data.moveEmail(from, to));
  }

  @MessagePattern({ cmd: 'account_export' })
  export(@Payload() { userId, email }: Account) {
    return rpc(() => this.data.export(userId, email));
  }
}
