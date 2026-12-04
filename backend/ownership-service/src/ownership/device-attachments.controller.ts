import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  AttachmentFile,
  DeviceAttachmentsService,
} from './device-attachments.service';
import { rpc } from './tracking-devices.controller';
import { Actor } from './actor';

/** A tracked device's attachments, over TCP: their files are the gateway's. */
@Controller()
export class DeviceAttachmentsController {
  constructor(private readonly attachments: DeviceAttachmentsService) {}

  @MessagePattern({ cmd: 'tracking_add_attachments' })
  add(
    @Payload()
    {
      code,
      actor,
      eventId,
      files,
    }: {
      code: string;
      actor: Actor;
      eventId?: string | null;
      files: AttachmentFile[];
    },
  ) {
    return rpc(() =>
      this.attachments.add(code, actor, eventId ?? null, files),
    );
  }

  @MessagePattern({ cmd: 'tracking_attachments' })
  list(@Payload() { code, actor }: { code: string; actor: Actor }) {
    return rpc(() => this.attachments.list(code, actor));
  }

  @MessagePattern({ cmd: 'tracking_attachment_file' })
  file(@Payload() { id, actor }: { id: string; actor: Actor }) {
    return rpc(() => this.attachments.file(id, actor));
  }

  @MessagePattern({ cmd: 'tracking_delete_attachment' })
  remove(@Payload() { id, actor }: { id: string; actor: Actor }) {
    return rpc(() => this.attachments.remove(id, actor));
  }
}
