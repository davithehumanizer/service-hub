import { Module } from '@nestjs/common';
import { RolesModule } from 'src/roles/roles.module';
import { AuthModule } from 'src/auth/auth.module';
import { ActorResolver } from './actor';
import {
  InvitationsController,
  OrganizationsController,
} from './organizations.controller';
import { AdminOrganizationsController } from './admin-organizations.controller';
import {
  AdminOrganizationRequestsController,
  OrganizationRequestsController,
} from './organization-requests.controller';

/** Organizations live in user-management; the tracking routes ask who acts here. */
@Module({
  imports: [RolesModule, AuthModule],
  controllers: [
    OrganizationsController,
    InvitationsController,
    AdminOrganizationsController,
    OrganizationRequestsController,
    AdminOrganizationRequestsController,
  ],
  providers: [ActorResolver],
  exports: [ActorResolver],
})
export class OrganizationsModule {}
