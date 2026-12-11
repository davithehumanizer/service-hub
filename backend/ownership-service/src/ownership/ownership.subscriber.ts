import { Injectable } from '@nestjs/common';
import { DataSource, EntitySubscriberInterface, InsertEvent } from 'typeorm';
import { Ownership } from './ownership.entity';
import { DeviceEvent } from './device-event.entity';
import { DeviceEventSource, DeviceEventType } from './enums/device-event.enum';
import { today } from './day';

/**
 * Every way a device comes in, the repair journey included, starts its
 * history with a `registered` event, in the same transaction.
 */
@Injectable()
export class OwnershipSubscriber
  implements EntitySubscriberInterface<Ownership>
{
  constructor(dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  listenTo() {
    return Ownership;
  }

  async afterInsert({ entity, manager }: InsertEvent<Ownership>) {
    await manager.insert(DeviceEvent, {
      ownershipId: entity.id,
      type: DeviceEventType.Registered,
      occurredAt: today(),
      source: DeviceEventSource.System,
      // A person's own device, or the member who registered it.
      authorUserId: (entity.registeredByUserId ?? entity.userId) as number,
      authorOrganizationId: entity.organizationId ?? null,
    });
  }
}
