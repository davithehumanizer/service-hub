import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Post,
  Version,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { firstValueFrom } from 'rxjs';
import { RepairerDto } from './dto/repairer.dto';
import {
  CorrectRepairerClaimDto,
  RepairerClaimCorrectedDto,
  RepairerClaimRemovedDto,
  RepairerClaimSentDto,
  RepairerClaimTokenDto,
  StartRepairerClaimDto,
} from './dto/repairer-claim.dto';
import { claimEmail } from './claim-email';
import { statusOf } from './repairers.controller';
import { ErasureJournal } from '../retention/erasure-journal';

/**
 * "This is my business": whoever holds the address on a repairer's page
 * corrects or removes it, without an account, through a link sent there.
 */
@ApiTags('Repairers')
@Controller('repairer-claims')
export class RepairerClaimsController {
  private readonly logger = new Logger(RepairerClaimsController.name);

  constructor(
    @Inject('REPAIRERS_SERVICE') private readonly repairers: ClientProxy,
    @Inject('NOTIFICATIONS_SERVICE') private readonly notifications: ClientProxy,
    private readonly journal: ErasureJournal,
  ) {}

  // Each call emails a business: few per visitor, and one per page every ten minutes.
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  @Version('1')
  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send the holder of a repairer page a link to correct or remove it',
    description:
      'No account needed: the link goes to the address on the page and works for one hour. One link per page every ten minutes.',
  })
  @ApiBody({ type: StartRepairerClaimDto })
  @ApiResponse({ status: 200, type: RepairerClaimSentDto })
  @ApiResponse({ status: 400, description: 'REPAIRER_HAS_NO_EMAIL: the page gives no address to check; write to privacy@.' })
  @ApiResponse({ status: 404, description: 'No such published repairer.' })
  @ApiResponse({ status: 429, description: 'CLAIM_TOO_SOON, or too many requests.' })
  @ApiResponse({ status: 503, description: 'EMAIL_NOT_SENT.' })
  async start(@Body() dto: StartRepairerClaimDto): Promise<RepairerClaimSentDto> {
    const { token, email, name } = await this.call('repairer_claim_start', {
      repairerId: dto.repairerId,
    });
    const frontend = process.env.FRONTEND_URL || 'http://localhost:3010';
    // After #: the token never reaches a server log or a Referer.
    const url = `${frontend}/repairer-claim#${token}`;
    const result = await firstValueFrom(
      this.notifications.send(
        { cmd: 'send_email' },
        { to: email, ...claimEmail(dto.language, name, url), language: dto.language ?? null },
      ),
    ).catch(() => null);
    if (result?.success !== true) {
      this.logger.error('Repairer claim email not sent', { repairerId: dto.repairerId });
      // Otherwise the next try would wait ten minutes for a link never received.
      await firstValueFrom(this.repairers.send({ cmd: 'repairer_claim_cancel' }, { token })).catch(() => null);
      throw new HttpException('EMAIL_NOT_SENT', HttpStatus.SERVICE_UNAVAILABLE);
    }
    return { sent: true };
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Version('1')
  @Post('open')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'The repairer page a link opens, to correct it' })
  @ApiBody({ type: RepairerClaimTokenDto })
  @ApiResponse({ status: 200, type: RepairerDto })
  @ApiResponse({ status: 400, description: 'INVALID_OR_EXPIRED_TOKEN.' })
  open(@Body() dto: RepairerClaimTokenDto) {
    return this.call('repairer_claim_open', { token: dto.token });
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Version('1')
  @Post('remove')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Remove the repairer page for good',
    description: 'It leaves the directory at once, and no import or proposal brings it back.',
  })
  @ApiBody({ type: RepairerClaimTokenDto })
  @ApiResponse({ status: 200, type: RepairerClaimRemovedDto })
  @ApiResponse({ status: 400, description: 'INVALID_OR_EXPIRED_TOKEN.' })
  async remove(@Body() dto: RepairerClaimTokenDto): Promise<RepairerClaimRemovedDto> {
    const { repairerId } = await this.call('repairer_claim_remove', { token: dto.token });
    await this.journal.record({ repairer: repairerId });
    return { removed: true };
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Version('1')
  @Post('correct')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Correct the repairer page',
    description: 'The change waits for an administrator, as any change to a published repairer. The link is then spent.',
  })
  @ApiBody({ type: CorrectRepairerClaimDto })
  @ApiResponse({ status: 200, type: RepairerClaimCorrectedDto })
  @ApiResponse({ status: 400, description: 'INVALID_OR_EXPIRED_TOKEN, or a required field emptied.' })
  correct(@Body() dto: CorrectRepairerClaimDto): Promise<RepairerClaimCorrectedDto> {
    return this.call('repairer_claim_correct', { token: dto.token, changes: dto.changes });
  }

  private async call(cmd: string, payload: object): Promise<any> {
    try {
      return await firstValueFrom(this.repairers.send({ cmd }, payload));
    } catch (error) {
      const message: string = error?.message || 'Failed';
      if (statusOf(message) === HttpStatus.INTERNAL_SERVER_ERROR) {
        this.logger.error(`${cmd} error`, error?.stack);
      }
      throw new HttpException(message, statusOf(message));
    }
  }
}
