import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import {
  TrackedDeviceChanges,
  TrackedDeviceQuery,
  TrackingDevicesService,
} from './tracking-devices.service';
import { DeviceEventsService } from './device-events.service';

// An HttpException thrown here would reach the gateway as "Internal server
// error": its message and its status are passed on instead.
export const rpc = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw new RpcException({
      message: (error as Error).message,
      status: (error as { status?: number }).status,
    });
  }
};

// A date travels over TCP as a string; null clears it.
const revive = <T extends { acquiredAt?: Date | string | null }>(
  changes: T,
): T => ({
  ...changes,
  ...(changes.acquiredAt != null
    ? { acquiredAt: new Date(changes.acquiredAt) }
    : {}),
});

/** Tracked devices, over TCP, for the gateway's /api/v1/tracking/devices. */
@Controller()
export class TrackingDevicesController {
  constructor(
    private readonly devices: TrackingDevicesService,
    private readonly events: DeviceEventsService,
  ) {}

  @MessagePattern({ cmd: 'tracking_register_device' })
  register(
    @Payload()
    {
      userId,
      device,
    }: {
      userId: number;
      device: TrackedDeviceChanges & { modelId: number };
    },
  ) {
    return rpc(() => this.devices.register(userId, revive(device)));
  }

  /** Each device with how many interventions it had, and the latest. */
  @MessagePattern({ cmd: 'tracking_list_devices' })
  list(@Payload() query: TrackedDeviceQuery) {
    return rpc(async () => {
      const page = await this.devices.list(query);
      const summaries = await this.events.summaries(page.items.map((d) => d.id));
      return {
        ...page,
        items: page.items.map((d) => ({
          ...d,
          interventions: summaries[d.id]?.interventions ?? 0,
          lastInterventionAt: summaries[d.id]?.lastInterventionAt ?? null,
        })),
      };
    });
  }

  @MessagePattern({ cmd: 'tracking_device_model_ids' })
  modelIds(@Payload() { userId }: { userId: number }) {
    return rpc(() => this.devices.modelIds(userId));
  }

  /** The device and its overview's figures. */
  @MessagePattern({ cmd: 'tracking_get_device' })
  get(@Payload() { code, userId }: { code: string; userId: number }) {
    return rpc(async () => {
      const device = await this.devices.get(code, userId);
      return {
        ...device,
        indicators: await this.events.indicators(device, userId),
      };
    });
  }

  @MessagePattern({ cmd: 'tracking_update_device' })
  update(
    @Payload()
    {
      code,
      userId,
      changes,
    }: {
      code: string;
      userId: number;
      changes: TrackedDeviceChanges;
    },
  ) {
    return rpc(() => this.devices.update(code, userId, revive(changes)));
  }

  @MessagePattern({ cmd: 'tracking_archive_device' })
  archive(@Payload() { code, userId }: { code: string; userId: number }) {
    return rpc(() => this.devices.archive(code, userId));
  }
}
