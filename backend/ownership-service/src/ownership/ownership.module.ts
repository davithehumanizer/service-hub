import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Ownership } from './ownership.entity';
import { OwnershipService } from './ownership.service';
import { OwnershipController } from './ownership.controller';
import { PersonalDevicesService } from './personal-devices.service';
import { PersonalDevicesController } from './personal-devices.controller';
import { TrackingDevicesService } from './tracking-devices.service';
import { TrackingDevicesController } from './tracking-devices.controller';
import { DeviceEvent } from './device-event.entity';
import { DeviceEventPart } from './device-event-part.entity';
import { DeviceEventsService } from './device-events.service';
import { DeviceEventsController } from './device-events.controller';
import { OwnershipSubscriber } from './ownership.subscriber';

@Module({
  imports: [
    TypeOrmModule.forFeature([Ownership, DeviceEvent, DeviceEventPart]),
  ],
  providers: [
    OwnershipService,
    PersonalDevicesService,
    TrackingDevicesService,
    DeviceEventsService,
    OwnershipSubscriber,
  ],
  controllers: [
    OwnershipController,
    PersonalDevicesController,
    TrackingDevicesController,
    DeviceEventsController,
  ],
  exports: [OwnershipService, TypeOrmModule],
})
export class OwnershipModule {}
