import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBody, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { firstValueFrom } from 'rxjs';
import { FlexibleAuthGuard } from 'src/auth/flexible-auth.guard';
import { PermissionsGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permission.decorator';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { DeviceModelDto } from 'src/devices/dto/device-model.dto';
import { ActorResolver } from 'src/organizations/actor';
import {
  AcceptedTransferDto,
  AcceptTransferDto,
  CreateTransferDto,
  ResendTransferDto,
  SentTransferDto,
  TransferDto,
  TransferPreviewDto,
  TransferRefDto,
  TransfersQueryDto,
} from './dto/transfer.dto';
import { byWhom, callService, localeOf, NOT_SIGNED_IN, User, userOf } from './tracking-rpc';

/** A transfer as ownership-service gives it. */
type Stored = Omit<TransferDto, 'model' | 'from'> & {
  modelId: number | null;
  from: { userId: number | null; organizationId: string | null };
};
type Issued = { transfer: Stored; token: string };
type Account = {
  email?: string;
  profile?: { firstName?: string | null; lastName?: string | null } | null;
};

const NO_TRANSFER = 'No such offer for the signed-in account, or not of a device it holds.';

/**
 * Passing a device from one holder to another (docs/device-tracking.md
 * §6.9): its holder offers it to an e-mail address; the account with that
 * address accepts it into one of its spaces, or declines it. A verified
 * account's address is proof enough, so an offer listed in the app is
 * answered by its id; the e-mailed link carries a token for whoever opens
 * it before signing in.
 */
@ApiTags('Device tracking')
@Controller('tracking')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class TrackingTransfersController {
  private readonly logger = new Logger(TrackingTransfersController.name);

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    private readonly resolver: DeviceModelResolver,
    private readonly actors: ActorResolver,
  ) {}

  @Permissions('tracking.use')
  @Post('devices/:code/transfers')
  @ApiOperation({
    summary: 'Offer a device to someone',
    description:
      'By email, valid 14 days, one at a time per device. The link comes back too, to pass on when the email does not leave. Until it is accepted, the device stays where it is.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiBody({ type: CreateTransferDto })
  @ApiResponse({ status: 201, type: SentTransferDto })
  @ApiResponse({ status: 400, description: 'Not an email address.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device within the signed-in user’s reach.' })
  @ApiResponse({ status: 409, description: 'TRANSFER_PENDING: an offer of it is still pending.' })
  async create(
    @Request() req: User,
    @Param('code') code: string,
    @Body() body: CreateTransferDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<SentTransferDto> {
    const actor = await this.actors.of(req);
    const issued = await this.call<Issued>('tracking_transfer_create', {
      code,
      actor,
      toEmail: body.email,
    });
    const sent = await this.send(issued, acceptLanguage, true);
    this.logger.log('Tracked device offered', {
      event: 'tracking_transfer_offered',
      ...byWhom(actor, issued.transfer.from.organizationId ? 'organization' : 'personal'),
      code: issued.transfer.code,
      emailSent: sent.emailSent,
    });
    return sent;
  }

  @Permissions('tracking.use')
  @Post('transfers/:id/resend')
  @ApiOperation({
    summary: 'Renew an offer’s link',
    description:
      'Valid 14 days again, emailed unless `sendEmail` is false. The former link stops working.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({ type: ResendTransferDto })
  @ApiResponse({ status: 201, type: SentTransferDto })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: NO_TRANSFER })
  async resend(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ResendTransferDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<SentTransferDto> {
    const issued = await this.call<Issued>('tracking_transfer_renew', {
      id,
      actor: await this.actors.of(req),
    });
    return this.send(issued, acceptLanguage, body.sendEmail ?? true);
  }

  @Permissions('tracking.use')
  @Delete('transfers/:id')
  @ApiOperation({ summary: 'Withdraw an offer still pending' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Withdrawn.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: NO_TRANSFER })
  async cancel(@Request() req: User, @Param('id', ParseUUIDPipe) id: string) {
    const actor = await this.actors.of(req);
    const result = await this.call('tracking_transfer_cancel', { id, actor });
    this.logger.log('Tracked device offer withdrawn', {
      event: 'tracking_transfer_cancelled',
      category: 'device_tracking',
      userId: actor.userId,
      transferId: id,
    });
    return result;
  }

  @Permissions('tracking.use')
  @Get('transfers')
  @ApiOperation({
    summary: 'Offers still pending',
    description:
      'Incoming: offered to the signed-in account’s address, and still valid, with who offers them. Outgoing: of one of its spaces’ devices, expired ones included.',
  })
  @ApiResponse({ status: 200, type: [TransferDto] })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  async list(
    @Request() req: User,
    @Query() query: TransfersQueryDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TransferDto[]> {
    if (query.direction === 'incoming') {
      const found = await this.call<Stored[]>('tracking_transfers_incoming', {
        email: (await this.account(userOf(req)))?.email ?? '',
      });
      return this.withModels(found, acceptLanguage, true);
    }
    const found = await this.call<Stored[]>('tracking_transfers_outgoing', {
      actor: await this.actors.of(req),
      space: query.space,
    });
    return this.withModels(found, acceptLanguage, false);
  }

  @Permissions('tracking.use')
  @Post('transfers/lookup')
  @HttpCode(200)
  @ApiOperation({
    summary: 'See an offer before answering it',
    description:
      'The device and a glimpse of its history, for the account it was sent to. Another account holding the link sees the address it was sent to, the device’s code and model, and nothing of its history.',
  })
  @ApiBody({ type: TransferRefDto })
  @ApiResponse({ status: 200, type: TransferPreviewDto })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such offer.' })
  async lookup(
    @Request() req: User,
    @Body() body: TransferRefDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TransferPreviewDto> {
    const userId = userOf(req);
    const [account, membership] = await Promise.all([
      this.account(userId),
      this.actors.membership(userId),
    ]);
    const preview = await this.call<
      Omit<TransferPreviewDto, 'transfer' | 'organization'> & { transfer: Stored }
    >('tracking_transfer_lookup', { ref: this.ref(body), email: account?.email ?? '' });
    const [transfer] = await this.withModels(
      [{ ...preview.transfer, nickname: null }],
      acceptLanguage,
      preview.forThisAccount,
    );
    return {
      forThisAccount: preview.forThisAccount,
      transfer,
      device: preview.device,
      organization: membership?.name ?? null,
    };
  }

  @Permissions('tracking.use')
  @Post('transfers/accept')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Accept an offer',
    description:
      'Into the signed-in user’s own space, or their organization’s. The device restarts from that space’s first status, its passport closes, and its history records the transfer. Its former holder no longer sees it.',
  })
  @ApiBody({ type: AcceptTransferDto })
  @ApiResponse({ status: 200, type: AcceptedTransferDto })
  @ApiResponse({ status: 400, description: 'ALREADY_HOLDER: the space chosen already holds it.' })
  @ApiResponse({ status: 403, description: 'TRANSFER_FOR_ANOTHER_EMAIL, NOT_IN_AN_ORGANIZATION, or ' + NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such offer.' })
  @ApiResponse({ status: 410, description: 'TRANSFER_CLOSED or TRANSFER_EXPIRED.' })
  async accept(@Request() req: User, @Body() body: AcceptTransferDto): Promise<AcceptedTransferDto> {
    const actor = await this.actors.of(req);
    const accepted = await this.call<AcceptedTransferDto>('tracking_transfer_accept', {
      ref: this.ref(body),
      actor,
      email: (await this.account(actor.userId))?.email ?? '',
      space: body.space,
    });
    this.logger.log('Tracked device offer accepted', {
      event: 'tracking_transfer_accepted',
      ...byWhom(actor, accepted.space),
      code: accepted.code,
    });
    return accepted;
  }

  @Permissions('tracking.use')
  @Post('transfers/decline')
  @HttpCode(200)
  @ApiOperation({ summary: 'Decline an offer', description: 'The device stays with its holder.' })
  @ApiBody({ type: TransferRefDto })
  @ApiResponse({ status: 200, description: 'Declined.' })
  @ApiResponse({ status: 403, description: 'TRANSFER_FOR_ANOTHER_EMAIL, or ' + NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such offer.' })
  @ApiResponse({ status: 410, description: 'TRANSFER_CLOSED or TRANSFER_EXPIRED.' })
  async decline(@Request() req: User, @Body() body: TransferRefDto) {
    const userId = userOf(req);
    const result = await this.call('tracking_transfer_decline', {
      ref: this.ref(body),
      email: (await this.account(userId))?.email ?? '',
    });
    this.logger.log('Tracked device offer declined', {
      event: 'tracking_transfer_declined',
      category: 'device_tracking',
      userId,
    });
    return result;
  }

  /** The email offering it, and the link: a failed email leaves the offer standing. */
  private async send(
    issued: Issued,
    acceptLanguage: string | undefined,
    sendEmail: boolean,
  ): Promise<SentTransferDto> {
    const [transfer] = await this.withModels([issued.transfer], acceptLanguage, false);
    try {
      const { emailSent, link } = await this.call<{ emailSent: boolean; link: string }>(
        'transfer_email',
        {
          token: issued.token,
          toEmail: issued.transfer.toEmail,
          locale: localeOf(acceptLanguage),
          device: transfer.model
            ? [transfer.model.brand, transfer.model.name].filter(Boolean).join(' ')
            : null,
          code: issued.transfer.code,
          fromUserId: issued.transfer.from.userId,
          fromOrganizationId: issued.transfer.from.organizationId,
          sendEmail,
        },
        this.users,
      );
      return { transfer, emailSent, link };
    } catch {
      return { transfer, emailSent: false, link: null };
    }
  }

  /** Each with its model, and, for its recipient, who offers it. */
  private async withModels(
    found: Stored[],
    acceptLanguage: string | undefined,
    withSender: boolean,
  ): Promise<TransferDto[]> {
    const [models, senders] = await Promise.all([
      this.resolver.models(
        found.map((t) => t.modelId).filter((id): id is number => id != null),
        localeOf(acceptLanguage),
      ),
      withSender ? this.senders(found) : new Map<Stored, string | null>(),
    ]);
    const byId = new Map<number, DeviceModelDto>(models.map((m) => [m.id, m]));
    return found.map((t) => ({
      id: t.id,
      code: t.code,
      model: (t.modelId != null && byId.get(t.modelId)) || null,
      nickname: t.nickname,
      toEmail: t.toEmail,
      status: t.status,
      expiresAt: t.expiresAt,
      expired: t.expired,
      createdAt: t.createdAt,
      from: senders.get(t) ?? null,
    }));
  }

  /** An organization by its name; a person by theirs, or their address, as in the email. */
  private async senders(found: Stored[]): Promise<Map<Stored, string | null>> {
    const organizationIds = [
      ...new Set(found.map((t) => t.from.organizationId).filter((id): id is string => !!id)),
    ];
    const names = organizationIds.length
      ? await this.call<Record<string, string>>(
          'organization_names',
          { ids: organizationIds },
          this.users,
        ).catch(() => ({}) as Record<string, string>)
      : {};
    const people = new Map<number, string | null>();
    for (const t of found) {
      const userId = t.from.userId;
      if (t.from.organizationId || userId == null || people.has(userId)) continue;
      const account = await this.account(userId);
      const name = [account?.profile?.firstName, account?.profile?.lastName]
        .filter(Boolean)
        .join(' ');
      people.set(userId, name || account?.email || null);
    }
    return new Map(
      found.map((t) => [
        t,
        t.from.organizationId
          ? (names[t.from.organizationId] ?? null)
          : t.from.userId != null
            ? (people.get(t.from.userId) ?? null)
            : null,
      ]),
    );
  }

  /** The account, for its address: what a transfer is sent to. */
  private async account(userId: number): Promise<Account | null> {
    try {
      return await firstValueFrom(
        this.users.send<Account | null>({ cmd: 'find_user_by_id' }, userId),
      );
    } catch (error) {
      this.logger.warn(`Account ${userId} not read: ${error?.message}`);
      return null;
    }
  }

  private ref(body: TransferRefDto) {
    return { token: body.token, id: body.id };
  }

  private call<T>(cmd: string, payload: object, client: ClientProxy = this.ownership): Promise<T> {
    return callService<T>(this.logger, client, cmd, payload);
  }
}

