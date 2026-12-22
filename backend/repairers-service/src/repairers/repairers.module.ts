import { Module } from '@nestjs/common';
import { RepairersController } from './repairers.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Repairer } from './repairer.entity';
import { RepairersServiceProvider } from './providers/repairers-service.provider';
import { RepairerImporterService } from './services/repairerImporter.service';
import { RepairerReportsService } from './services/repairer-reports.service';
import { RepairerDevice } from './repairer-device.entity';
import { RepairerReport } from './repairer-report.entity';
import { RepairerRevision } from './repairer-revision.entity';
import { RepairerExclusion } from './repairer-exclusion.entity';
import { RepairerClaim } from './repairer-claim.entity';
import { RepairerExclusionsService } from './services/repairer-exclusions.service';
import { RepairerClaimsService } from './services/repairer-claims.service';
import { RepairerClaimsController } from './repairer-claims.controller';
import { RepairerProposalsService } from './services/repairer-proposals.service';
import { CommandModule } from 'nestjs-command';
import { SyncRepairersCommand } from './commands/sync-repairers.command';
import { SearchModule } from '../search/search.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Repairer,
      RepairerDevice,
      RepairerReport,
      RepairerRevision,
      RepairerExclusion,
      RepairerClaim,
    ]),
    CommandModule,
    SearchModule,
  ],
  providers: [
    RepairersServiceProvider,
    RepairerImporterService,
    RepairerReportsService,
    RepairerProposalsService,
    RepairerExclusionsService,
    RepairerClaimsService,
    SyncRepairersCommand,
  ],
  controllers: [RepairersController, RepairerClaimsController],
  exports: [RepairersServiceProvider],
})
export class RepairersModule {}
