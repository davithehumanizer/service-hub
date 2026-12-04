import { Module } from '@nestjs/common';
import { OwnershipModule } from 'src/ownership/ownership.module';
import { DevicesModule } from 'src/devices/devices.module';
import { RolesModule } from 'src/roles/roles.module';
import { AuthModule } from 'src/auth/auth.module';
import { OrganizationsModule } from 'src/organizations/organizations.module';
import { TrackingDevicesController } from './tracking-devices.controller';
import { TrackingEventsController } from './tracking-events.controller';
import { TrackingAttachmentsController } from './tracking-attachments.controller';
import { PassportsController } from './passports.controller';

/** Device tracking: the devices live in ownership-service. */
@Module({
  imports: [
    RolesModule,
    AuthModule,
    DevicesModule,
    OwnershipModule,
    OrganizationsModule,
  ],
  controllers: [
    TrackingDevicesController,
    TrackingEventsController,
    TrackingAttachmentsController,
    PassportsController,
  ],
})
export class TrackingModule {}
