import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import { DeviceTransfersService, TransferRef } from './device-transfers.service';
import { rpc } from './tracking-devices.controller';
import { Actor, Space } from './actor';

/**
 * Transfers, over TCP, for the gateway's /api/v1/tracking/transfers. The
 * gateway passes the signed-in account's e-mail, which is what a transfer is
 * addressed to.
 */
@Controller()
export class DeviceTransfersController {
  constructor(private readonly transfers: DeviceTransfersService) {}

  @MessagePattern({ cmd: 'tracking_transfer_create' })
  create(
    @Payload() { code, actor, toEmail }: { code: string; actor: Actor; toEmail: string },
  ) {
    return rpc(() => this.transfers.create(code, actor, toEmail));
  }

  @MessagePattern({ cmd: 'tracking_transfer_renew' })
  renew(@Payload() { id, actor }: { id: string; actor: Actor }) {
    return rpc(() => this.transfers.renew(id, actor));
  }

  @MessagePattern({ cmd: 'tracking_transfer_cancel' })
  cancel(@Payload() { id, actor }: { id: string; actor: Actor }) {
    return rpc(() => this.transfers.cancel(id, actor));
  }

  @MessagePattern({ cmd: 'tracking_transfers_outgoing' })
  outgoing(@Payload() { actor, space }: { actor: Actor; space?: Space }) {
    return rpc(() => this.transfers.outgoing(actor, space));
  }

  @MessagePattern({ cmd: 'tracking_transfers_incoming' })
  incoming(@Payload() { email }: { email: string }) {
    return rpc(() => this.transfers.incoming(email));
  }

  @MessagePattern({ cmd: 'tracking_transfer_lookup' })
  lookup(@Payload() { ref, email }: { ref: TransferRef; email: string }) {
    return rpc(() => this.transfers.lookup(ref, email));
  }

  @MessagePattern({ cmd: 'tracking_transfer_accept' })
  accept(
    @Payload()
    { ref, actor, email, space }: { ref: TransferRef; actor: Actor; email: string; space?: Space },
  ) {
    return rpc(() => this.transfers.accept(ref, actor, email, space));
  }

  @MessagePattern({ cmd: 'tracking_transfer_decline' })
  decline(@Payload() { ref, email }: { ref: TransferRef; email: string }) {
    return rpc(() => this.transfers.decline(ref, email));
  }
}
