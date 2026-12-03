import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  DeviceEventsService,
  EventInput,
  EventView,
  TimelineQuery,
} from './device-events.service';
import { DeviceAttachmentsService } from './device-attachments.service';
import { rpc } from './tracking-devices.controller';

/** A tracked device's history, over TCP, for the gateway's /api/v1/tracking. */
@Controller()
export class DeviceEventsController {
  constructor(
    private readonly events: DeviceEventsService,
    private readonly attachments: DeviceAttachmentsService,
  ) {}

  /** Each event with its photos and PDFs. */
  private async withAttachments(events: EventView[], userId: number) {
    const byEvent = await this.attachments.ofEvents(
      events.map((e) => e.id),
      userId,
    );
    return events.map((e) => ({ ...e, attachments: byEvent[e.id] ?? [] }));
  }

  @MessagePattern({ cmd: 'tracking_add_event' })
  add(
    @Payload()
    {
      code,
      userId,
      event,
    }: {
      code: string;
      userId: number;
      event: EventInput & { type: string; occurredAt: string; status?: string };
    },
  ) {
    return rpc(async () => ({
      ...(await this.events.add(code, userId, event)),
      attachments: [],
    }));
  }

  @MessagePattern({ cmd: 'tracking_change_status' })
  changeStatus(
    @Payload()
    { code, userId, status }: { code: string; userId: number; status: string },
  ) {
    return rpc(() => this.events.changeStatus(code, userId, status));
  }

  @MessagePattern({ cmd: 'tracking_timeline' })
  timeline(
    @Payload()
    {
      code,
      userId,
      query,
    }: {
      code: string;
      userId: number;
      query?: TimelineQuery;
    },
  ) {
    return rpc(async () => {
      const page = await this.events.timeline(code, userId, query);
      return { ...page, items: await this.withAttachments(page.items, userId) };
    });
  }

  @MessagePattern({ cmd: 'tracking_update_event' })
  update(
    @Payload()
    { id, userId, changes }: { id: string; userId: number; changes: EventInput },
  ) {
    return rpc(async () => {
      const event = await this.events.update(id, userId, changes);
      return (await this.withAttachments([event], userId))[0];
    });
  }

  /** Its attachments go with it: their keys come back, for their files. */
  @MessagePattern({ cmd: 'tracking_delete_event' })
  remove(@Payload() { id, userId }: { id: string; userId: number }) {
    return rpc(async () => {
      const storageKeys = await this.attachments.keysOfEvent(id);
      return { ...(await this.events.remove(id, userId)), storageKeys };
    });
  }
}
