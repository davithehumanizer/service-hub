import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';
import {
  DeviceEventsService,
  EventInput,
  TimelineQuery,
} from './device-events.service';
import { rpc } from './tracking-devices.controller';

/** A tracked device's history, over TCP, for the gateway's /api/v1/tracking. */
@Controller()
export class DeviceEventsController {
  constructor(private readonly events: DeviceEventsService) {}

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
    return rpc(() => this.events.add(code, userId, event));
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
    return rpc(() => this.events.timeline(code, userId, query));
  }

  @MessagePattern({ cmd: 'tracking_update_event' })
  update(
    @Payload()
    { id, userId, changes }: { id: string; userId: number; changes: EventInput },
  ) {
    return rpc(() => this.events.update(id, userId, changes));
  }

  @MessagePattern({ cmd: 'tracking_delete_event' })
  remove(@Payload() { id, userId }: { id: string; userId: number }) {
    return rpc(() => this.events.remove(id, userId));
  }
}
