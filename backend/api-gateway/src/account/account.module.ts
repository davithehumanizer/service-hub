import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { RolesModule } from 'src/roles/roles.module';
import { AuthModule } from 'src/auth/auth.module';
import { UsersModule } from 'src/users/users.module';
import { OwnershipModule } from 'src/ownership/ownership.module';
import { DevicesModule } from 'src/devices/devices.module';
import { RepairersModule } from 'src/repairers/repairers.module';
import { AccountController } from './account.controller';
import { AccountDeletionService } from './account-deletion.service';
import { FormerEmailsService } from './former-emails.service';

/** A user's own account: it calls every service that holds something of it. */
@Module({
  imports: [
    RolesModule,
    AuthModule,
    UsersModule,
    OwnershipModule,
    DevicesModule,
    RepairersModule,
    ClientsModule.registerAsync([
      {
        name: 'REPAIR_MONITOR_SERVICE',
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (configService: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: configService.get('REPAIR_MONITOR_SERVICE_HOST') || 'repair-monitor-service',
            port: parseInt(configService.get('REPAIR_MONITOR_SERVICE_PORT') || '3013', 10),
          },
        }),
      },
      {
        name: 'API_CATALOG_SERVICE',
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (configService: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: configService.get('API_CATALOG_SERVICE_HOST') || 'api-catalog-service',
            port: parseInt(configService.get('API_CATALOG_SERVICE_PORT') || '3011', 10),
          },
        }),
      },
      {
        name: 'NOTIFICATIONS_SERVICE',
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (configService: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: configService.get('NOTIFICATIONS_SERVICE_HOST') || 'notifications-service',
            port: parseInt(configService.get('NOTIFICATIONS_SERVICE_PORT') || '3004', 10),
          },
        }),
      },
    ]),
  ],
  controllers: [AccountController],
  providers: [AccountDeletionService, FormerEmailsService],
  exports: [AccountDeletionService, FormerEmailsService],
})
export class AccountModule {}
