import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { RolesModule } from 'src/roles/roles.module';
import { AuthModule } from 'src/auth/auth.module';
import { UsersModule } from 'src/users/users.module';
import { OwnershipModule } from 'src/ownership/ownership.module';
import { RepairersModule } from 'src/repairers/repairers.module';
import { AccountModule } from 'src/account/account.module';
import { RetentionService } from './retention.service';
import { RetentionController } from './retention.controller';

/** The nightly erasure of what the privacy policy keeps no longer. */
@Module({
  imports: [
    ConfigModule,
    RolesModule,
    AuthModule,
    UsersModule,
    OwnershipModule,
    RepairersModule,
    AccountModule,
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
      {
        name: 'SURVEYS_SERVICE',
        imports: [ConfigModule],
        inject: [ConfigService],
        useFactory: (configService: ConfigService) => ({
          transport: Transport.TCP,
          options: {
            host: configService.get('SURVEYS_SERVICE_HOST') || 'surveys-service',
            port: parseInt(configService.get('SURVEYS_SERVICE_PORT') || '3009', 10),
          },
        }),
      },
    ]),
  ],
  controllers: [RetentionController],
  providers: [RetentionService],
})
export class RetentionModule {}
