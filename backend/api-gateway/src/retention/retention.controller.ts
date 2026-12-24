import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
  Version,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { FlexibleAuthGuard } from 'src/auth/flexible-auth.guard';
import { PermissionsGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permission.decorator';
import { RetentionService } from './retention.service';
import { RetentionReportDto, RetentionRunDto } from './retention.dto';

@ApiTags('Retention')
@Controller('retention')
export class RetentionController {
  constructor(private readonly retention: RetentionService) {}

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('retention.run')
  @ApiBearerAuth()
  @Version('1')
  @Post('run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Run the nightly erasure of expired data now',
    description:
      'Expired links and sessions, old invitations, requests, reports, alerts and guest journeys, unconfirmed or long unused accounts. Counts only unless `dryRun` is false.',
  })
  @ApiBody({ type: RetentionRunDto })
  @ApiResponse({ status: 200, type: RetentionReportDto })
  @ApiResponse({ status: 409, description: 'RETENTION_RUNNING: a run is not finished.' })
  run(@Body() dto: RetentionRunDto): Promise<RetentionReportDto> {
    return this.retention.run(dto.dryRun !== false);
  }
}
