import { Module } from '@nestjs/common';
import { OwnershipModule } from 'src/ownership/ownership.module';
import { DevicesModule } from 'src/devices/devices.module';
import { RolesModule } from 'src/roles/roles.module';
import { AuthModule } from 'src/auth/auth.module';
import { TrackingDevicesController } from './tracking-devices.controller';
import { TrackingEventsController } from './tracking-events.controller';
import { TrackingAttachmentsController } from './tracking-attachments.controller';

/** Device tracking: the devices live in ownership-service. */
@Module({
  imports: [RolesModule, AuthModule, DevicesModule, OwnershipModule],
  controllers: [
    TrackingDevicesController,
    TrackingEventsController,
    TrackingAttachmentsController,
  ],
})
export class TrackingModule {}
