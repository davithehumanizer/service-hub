import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Param,
  Post,
  Put,
  Request,
  Res,
  UnauthorizedException,
  UseGuards,
  Version,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { firstValueFrom } from 'rxjs';
import type { Response } from 'express';
import { FlexibleAuthGuard } from 'src/auth/flexible-auth.guard';
import { PermissionsGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permission.decorator';
import { StorageService } from 'src/storage/storage.service';
import { SessionCheckService } from 'src/roles/session-check.service';
import { callService, localeOf } from 'src/tracking/tracking-rpc';
import {
  AccountDeletedDto,
  AccountTokenDto,
  ChangeEmailDto,
  ChangePasswordDto,
  ConnectedAppDto,
  EmailChangedDto,
  LanguageDto,
  LinkSentDto,
} from './dto/account.dto';

type Caller = {
  user?: { id?: number | string; isOAuth2?: boolean };
  scope?: string;
};

const ONLY_HERE = 'Only from the site itself, signed in: not through an application.';

/**
 * The account of the site's own session. An application acting for a user
 * may not export, change or delete their account.
 */
export const ownAccount = (req: Caller): number => {
  // Only an application's token gets a scope; `req.client` is Node's socket.
  if ('scope' in req || req.user?.isOAuth2) throw new ForbiddenException(ONLY_HERE);
  const id = Number(req.user?.id);
  if (!Number.isInteger(id)) throw new UnauthorizedException('Sign in first');
  return id;
};

/** A signed-in user's own account: their data, its address, its deletion. */
@ApiTags('Account')
@Controller('account')
export class AccountController {
  private readonly logger = new Logger(AccountController.name);

  constructor(
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    @Inject('AUTH_SERVICE') private readonly auth: ClientProxy,
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('REPAIR_MONITOR_SERVICE') private readonly repairMonitor: ClientProxy,
    @Inject('DEVICES_SERVICE') private readonly devices: ClientProxy,
    @Inject('REPAIRERS_SERVICE') private readonly repairers: ClientProxy,
    @Inject('API_CATALOG_SERVICE') private readonly apiCatalog: ClientProxy,
    @Inject('NOTIFICATIONS_SERVICE') private readonly notifications: ClientProxy,
    private readonly storage: StorageService,
    private readonly sessions: SessionCheckService,
  ) {}

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.me')
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Version('1')
  @Get('export')
  @ApiOperation({
    summary: 'Everything the site holds about the signed-in account, as one JSON file',
    description:
      'The files added to devices come inside it, in base64. Logs are not included: they are kept 6 months.',
  })
  @ApiResponse({ status: 200, description: 'A JSON file to download.' })
  @ApiResponse({ status: 403, description: ONLY_HERE })
  async export(
    @Request() req: Caller,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Record<string, unknown>> {
    const userId = ownAccount(req);
    const account = await this.ask(this.users, 'account_export', { userId });
    const email = (account.account as { email: string }).email;
    const [applications, devices, journeys, catalogue, repairers, apiTools, alerts] =
      await Promise.all([
        this.ask(this.auth, 'account_export', { userId }),
        this.ask(this.ownership, 'account_export', { userId, email }),
        this.ask(this.repairMonitor, 'account_export', { userId }),
        this.ask(this.devices, 'account_export', { userId }),
        this.ask(this.repairers, 'account_export', { userId }),
        this.ask(this.apiCatalog, 'account_export', { userId }),
        this.ask(this.notifications, 'account_export', { email }),
      ]);
    const attachments = await Promise.all(
      (devices.attachments as { storageKey: string }[]).map(async ({ storageKey, ...file }) => {
        try {
          return { ...file, content: (await this.storage.getFile(storageKey)).toString('base64') };
        } catch {
          return { ...file, content: null };
        }
      }),
    );
    this.logger.log('Account exported', { event: 'account_exported', category: 'account', userId });
    const day = new Date().toISOString().slice(0, 10);
    res.set('Content-Disposition', `attachment; filename="service-hub-data-${day}.json"`);
    return {
      exportedAt: new Date().toISOString(),
      ...account,
      devices: { ...devices, attachments },
      repairJourneys: journeys,
      catalogue,
      repairers,
      apiTools: apiTools.submitted,
      tutorialAlerts: alerts.tutorialAlerts,
      applications,
    };
  }

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.update')
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Version('1')
  @Put('password')
  @ApiOperation({
    summary: 'Change the password of the signed-in account',
    description: 'Every session ends, this one included.',
  })
  @ApiBody({ type: ChangePasswordDto })
  @ApiResponse({ status: 200, description: 'Changed; sign in again.' })
  @ApiResponse({ status: 400, description: 'WRONG_PASSWORD or PASSWORD_TOO_WEAK.' })
  async changePassword(@Request() req: Caller, @Body() dto: ChangePasswordDto) {
    const userId = ownAccount(req);
    const done = await this.ask(this.users, 'account_change_password', {
      userId,
      current: dto.current,
      next: dto.next,
    });
    this.sessions.forget(userId);
    this.logger.log('Password changed', { event: 'account_password_changed', category: 'account', userId });
    return done;
  }

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.update')
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Version('1')
  @Post('email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ask to change the address of the signed-in account',
    description: 'Nothing changes until the link emailed to the new address is followed, within the hour.',
  })
  @ApiBody({ type: ChangeEmailDto })
  @ApiResponse({ status: 200, type: LinkSentDto })
  @ApiResponse({ status: 400, description: 'WRONG_PASSWORD.' })
  @ApiResponse({ status: 409, description: 'EMAIL_TAKEN.' })
  async requestEmailChange(
    @Request() req: Caller,
    @Body() dto: ChangeEmailDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<LinkSentDto> {
    return this.ask(this.users, 'account_request_email_change', {
      userId: ownAccount(req),
      email: dto.email,
      password: dto.password,
      locale: localeOf(acceptLanguage),
    });
  }

  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Version('1')
  @Post('email/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Follow the link emailed to the new address',
    description:
      'The previous address is told. What was sent to it (transfers, invitations, tutorial alerts) follows the new one.',
  })
  @ApiBody({ type: AccountTokenDto })
  @ApiResponse({ status: 200, type: EmailChangedDto })
  @ApiResponse({ status: 400, description: 'INVALID_OR_EXPIRED_TOKEN.' })
  @ApiResponse({ status: 409, description: 'EMAIL_TAKEN meanwhile.' })
  async confirmEmailChange(@Body() dto: AccountTokenDto): Promise<EmailChangedDto> {
    const { email, previous, userId } = await this.ask(this.users, 'account_confirm_email_change', {
      token: dto.token,
    });
    // Otherwise neither the export nor a deletion would find them any more.
    const moves = await Promise.allSettled(
      [this.ownership, this.notifications].map((client) =>
        firstValueFrom(client.send({ cmd: 'account_email_changed' }, { from: previous, to: email })),
      ),
    );
    moves.forEach((move, i) => {
      if (move.status === 'rejected') {
        this.logger.error(
          `Email change of account ${userId} not carried to ${['devices', 'tutorial alerts'][i]}`,
          move.reason?.stack,
        );
      }
    });
    this.logger.log('Email changed', { event: 'account_email_changed', category: 'account', userId });
    return { email };
  }

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.update')
  @ApiBearerAuth()
  @Version('1')
  @Put('language')
  @ApiOperation({ summary: 'The language of the emails sent to the signed-in account' })
  @ApiBody({ type: LanguageDto })
  @ApiResponse({ status: 200, type: LanguageDto })
  async setLanguage(@Request() req: Caller, @Body() dto: LanguageDto): Promise<LanguageDto> {
    await this.ask(this.users, 'update_profile', {
      userId: ownAccount(req),
      profile: { language: dto.language },
    });
    return { language: dto.language };
  }

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.update')
  @ApiBearerAuth()
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  @Version('1')
  @Post('deletion')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ask to delete the signed-in account',
    description: 'Nothing is deleted until the link emailed is followed, within the hour.',
  })
  @ApiResponse({ status: 200, type: LinkSentDto })
  async requestDeletion(
    @Request() req: Caller,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<LinkSentDto> {
    return this.ask(this.users, 'account_request_deletion', {
      userId: ownAccount(req),
      locale: localeOf(acceptLanguage),
    });
  }

  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Version('1')
  @Post('deletion/confirm')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Follow the deletion link: the account goes for good',
    description:
      'Its sessions end first. Its devices, journeys, tutorial alerts and applications go; what it added to the catalogue, the repairers, the statistics and to devices held by others stays without its name. A deletion stopped on an error is finished by following the link again.',
  })
  @ApiBody({ type: AccountTokenDto })
  @ApiResponse({ status: 200, type: AccountDeletedDto })
  @ApiResponse({ status: 400, description: 'INVALID_OR_EXPIRED_TOKEN.' })
  @ApiResponse({ status: 500, description: 'Stopped at the step named; follow the link again.' })
  async confirmDeletion(@Body() dto: AccountTokenDto): Promise<AccountDeletedDto> {
    const { userId, email } = await this.ask(this.users, 'account_deletion_target', {
      token: dto.token,
    });
    await this.step('sessions', this.users, 'account_end_sessions', { userId });
    this.sessions.forget(userId);
    await this.step('applications', this.auth, 'account_forget', { userId });
    const { storageKeys } = await this.step('devices', this.ownership, 'account_forget', {
      userId,
      email,
    });
    let filesLeft = 0;
    for (const key of storageKeys as string[]) {
      try {
        await this.storage.deleteFile(key);
      } catch (error) {
        filesLeft += 1;
        this.logger.error(`File not deleted: ${key}`, error?.stack);
      }
    }
    await this.step('repair journeys', this.repairMonitor, 'account_forget', { userId });
    await this.step('catalogue', this.devices, 'account_forget', { userId });
    await this.step('repairers', this.repairers, 'account_forget', { userId });
    await this.step('API catalogue', this.apiCatalog, 'account_forget', { userId });
    await this.step('tutorial alerts', this.notifications, 'account_forget', { email });
    await this.step('account', this.users, 'account_forget', { userId });
    this.sessions.forget(userId);
    this.logger.log('Account deleted', {
      event: 'account_deleted',
      category: 'account',
      userId,
      filesLeft,
    });
    return { deleted: true, filesLeft, userId };
  }

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.update')
  @ApiBearerAuth()
  @Version('1')
  @Delete('organization')
  @ApiOperation({
    summary: 'Leave the organization of the signed-in account',
    description: 'What it registered stays the organization’s. Its last manager cannot leave.',
  })
  @ApiResponse({ status: 200, description: 'Left.' })
  @ApiResponse({ status: 404, description: 'MEMBER_NOT_FOUND.' })
  @ApiResponse({ status: 409, description: 'LAST_MANAGER.' })
  async leaveOrganization(@Request() req: Caller) {
    return this.ask(this.users, 'organization_leave', { userId: ownAccount(req) });
  }

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.me')
  @ApiBearerAuth()
  @Version('1')
  @Get('apps')
  @ApiOperation({ summary: 'The applications the signed-in account gave its identity to' })
  @ApiResponse({ status: 200, type: [ConnectedAppDto] })
  async apps(@Request() req: Caller): Promise<ConnectedAppDto[]> {
    return this.ask(this.auth, 'user_apps', { userId: ownAccount(req) });
  }

  @UseGuards(FlexibleAuthGuard, PermissionsGuard)
  @Permissions('user.update')
  @ApiBearerAuth()
  @Version('1')
  @Delete('apps/:clientId')
  @ApiOperation({
    summary: 'Cut an application off the signed-in account',
    description: 'It can no longer renew its access; a token already issued lasts its hour.',
  })
  @ApiParam({ name: 'clientId', type: 'string' })
  @ApiResponse({ status: 200, description: '`revoked` false if it had nothing left.' })
  async revokeApp(@Request() req: Caller, @Param('clientId') clientId: string) {
    return this.ask(this.auth, 'revoke_user_app', { userId: ownAccount(req), clientId });
  }

  private ask(client: ClientProxy, cmd: string, payload: object): Promise<any> {
    return callService(this.logger, client, cmd, payload);
  }

  /** One step of a deletion: what is done stays done, the link finishes it. */
  private async step(name: string, client: ClientProxy, cmd: string, payload: object): Promise<any> {
    try {
      return await firstValueFrom(client.send({ cmd }, payload));
    } catch (error) {
      this.logger.error(`Account deletion stopped at ${name}`, error?.stack);
      throw new HttpException(
        `Deletion stopped at ${name}: ${error?.message ?? 'unknown error'}. ` +
          'What was done stays done; follow the link again to finish.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
