import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { RetentionService } from './retention.service';
import { rpc } from '../organizations/organizations.controller';

/** The gateway's daily erasure of expired data, over TCP. */
@Controller()
export class RetentionController {
  constructor(private readonly retention: RetentionService) {}

  /** Counts only, unless `dryRun` is false. */
  @MessagePattern({ cmd: 'retention_purge' })
  purge(@Payload() d: { dryRun?: boolean }) {
    return rpc(() => this.retention.purge(d?.dryRun !== false));
  }

  @MessagePattern({ cmd: 'retention_due_accounts' })
  dueAccounts() {
    return rpc(() => this.retention.dueAccounts());
  }
}
