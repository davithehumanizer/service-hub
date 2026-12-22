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
import { DeviceAttachment } from './device-attachment.entity';
import { DeviceAttachmentsService } from './device-attachments.service';
import { DeviceAttachmentsController } from './device-attachments.controller';
import { PassportsService } from './passports.service';
import { PassportsController } from './passports.controller';
import { TrackingDashboardService } from './tracking-dashboard.service';
import { TrackingDashboardController } from './tracking-dashboard.controller';
import { DeviceTransfer } from './device-transfer.entity';
import { DeviceTransfersService } from './device-transfers.service';
import { DeviceTransfersController } from './device-transfers.controller';
import { AccountDataService } from './account-data.service';
import { AccountDataController } from './account-data.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Ownership,
      DeviceEvent,
      DeviceEventPart,
      DeviceAttachment,
      DeviceTransfer,
    ]),
  ],
  providers: [
    OwnershipService,
    PersonalDevicesService,
    TrackingDevicesService,
    DeviceEventsService,
    DeviceAttachmentsService,
    PassportsService,
    TrackingDashboardService,
    DeviceTransfersService,
    AccountDataService,
    OwnershipSubscriber,
  ],
  controllers: [
    OwnershipController,
    PersonalDevicesController,
    TrackingDevicesController,
    DeviceEventsController,
    DeviceAttachmentsController,
    PassportsController,
    TrackingDashboardController,
    DeviceTransfersController,
    AccountDataController,
  ],
  exports: [OwnershipService, TypeOrmModule],
})
export class OwnershipModule {}
