import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  AttachmentFile,
  DeviceAttachmentsService,
} from './device-attachments.service';
import { rpc } from './tracking-devices.controller';

/** A tracked device's attachments, over TCP: their files are the gateway's. */
@Controller()
export class DeviceAttachmentsController {
  constructor(private readonly attachments: DeviceAttachmentsService) {}

  @MessagePattern({ cmd: 'tracking_add_attachments' })
  add(
    @Payload()
    {
      code,
      userId,
      eventId,
      files,
    }: {
      code: string;
      userId: number;
      eventId?: string | null;
      files: AttachmentFile[];
    },
  ) {
    return rpc(() =>
      this.attachments.add(code, userId, eventId ?? null, files),
    );
  }

  @MessagePattern({ cmd: 'tracking_attachments' })
  list(@Payload() { code, userId }: { code: string; userId: number }) {
    return rpc(() => this.attachments.list(code, userId));
  }

  @MessagePattern({ cmd: 'tracking_attachment_file' })
  file(@Payload() { id, userId }: { id: string; userId: number }) {
    return rpc(() => this.attachments.file(id, userId));
  }

  @MessagePattern({ cmd: 'tracking_delete_attachment' })
  remove(@Payload() { id, userId }: { id: string; userId: number }) {
    return rpc(() => this.attachments.remove(id, userId));
  }
}
