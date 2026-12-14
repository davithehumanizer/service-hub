import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  DeviceEventsService,
  EventInput,
  EventView,
  JourneyRecord,
  JourneyStep,
  TimelineQuery,
} from './device-events.service';
import { DeviceAttachmentsService } from './device-attachments.service';
import { rpc } from './tracking-devices.controller';
import { Actor } from './actor';

/** A tracked device's history, over TCP, for the gateway's /api/v1/tracking. */
@Controller()
export class DeviceEventsController {
  constructor(
    private readonly events: DeviceEventsService,
    private readonly attachments: DeviceAttachmentsService,
  ) {}

  /** Each event with its photos and PDFs. */
  private async withAttachments(events: EventView[], actor: Actor) {
    const byEvent = await this.attachments.ofEvents(
      events.map((e) => e.id),
      actor,
    );
    return events.map((e) => ({ ...e, attachments: byEvent[e.id] ?? [] }));
  }

  @MessagePattern({ cmd: 'tracking_add_event' })
  add(
    @Payload()
    {
      code,
      actor,
      event,
    }: {
      code: string;
      actor: Actor;
      event: EventInput & { type: string; occurredAt: string; status?: string };
    },
  ) {
    return rpc(async () => ({
      ...(await this.events.add(code, actor, event)),
      attachments: [],
    }));
  }

  @MessagePattern({ cmd: 'tracking_change_status' })
  changeStatus(
    @Payload()
    { code, actor, status }: { code: string; actor: Actor; status: string },
  ) {
    return rpc(() => this.events.changeStatus(code, actor, status));
  }

  @MessagePattern({ cmd: 'tracking_timeline' })
  timeline(
    @Payload()
    {
      code,
      actor,
      query,
    }: {
      code: string;
      actor: Actor;
      query?: TimelineQuery;
    },
  ) {
    return rpc(async () => {
      const page = await this.events.timeline(code, actor, query);
      return { ...page, items: await this.withAttachments(page.items, actor) };
    });
  }

  @MessagePattern({ cmd: 'tracking_update_event' })
  update(
    @Payload()
    { id, actor, changes }: { id: string; actor: Actor; changes: EventInput },
  ) {
    return rpc(async () => {
      const event = await this.events.update(id, actor, changes);
      return (await this.withAttachments([event], actor))[0];
    });
  }

  /** From the gateway, once a repair journey is tied to its device or answered. */
  @MessagePattern({ cmd: 'record_journey_entries' })
  recordJourney(
    @Payload()
    {
      userId,
      ownershipId,
      step,
      journey,
    }: {
      userId: number;
      ownershipId: string;
      step: JourneyStep;
      journey: JourneyRecord;
    },
  ) {
    return rpc(() =>
      this.events.recordJourney(userId, ownershipId, step, journey),
    );
  }

  /** Its attachments go with it: their keys come back, for their files. */
  @MessagePattern({ cmd: 'tracking_delete_event' })
  remove(@Payload() { id, actor }: { id: string; actor: Actor }) {
    return rpc(async () => {
      const storageKeys = await this.attachments.keysOfEvent(id);
      return { ...(await this.events.remove(id, actor)), storageKeys };
    });
  }
}
