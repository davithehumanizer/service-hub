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
import { TrackingDashboardController } from './tracking-dashboard.controller';
import { TrackingTransfersController } from './tracking-transfers.controller';
import { ExternalAdaptersModule } from 'src/external-adapters/external-adapters.module';

/** Device tracking: the devices live in ownership-service. */
@Module({
  imports: [
    RolesModule,
    AuthModule,
    DevicesModule,
    OwnershipModule,
    OrganizationsModule,
    ExternalAdaptersModule,
  ],
  controllers: [
    TrackingDevicesController,
    TrackingEventsController,
    TrackingAttachmentsController,
    PassportsController,
    TrackingDashboardController,
    TrackingTransfersController,
  ],
})
export class TrackingModule {}
