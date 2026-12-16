import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserModule } from 'src/users/user.module';
import { User } from 'src/users/user.entity';
import { Organization } from './organization.entity';
import { OrganizationMember } from './organization-member.entity';
import { OrganizationInvitation } from './organization-invitation.entity';
import { OrganizationsService } from './organizations.service';
import { OrganizationsController } from './organizations.controller';
import { OrganizationRequest } from './organization-request.entity';
import { OrganizationRequestsService } from './organization-requests.service';
import { OrganizationRequestsController } from './organization-requests.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Organization,
      OrganizationMember,
      OrganizationInvitation,
      OrganizationRequest,
      User,
    ]),
    UserModule,
    ConfigModule,
  ],
  providers: [OrganizationsService, OrganizationRequestsService],
  controllers: [OrganizationsController, OrganizationRequestsController],
})
export class OrganizationsModule {}
