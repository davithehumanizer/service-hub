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
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { FlexibleAuthGuard } from 'src/auth/flexible-auth.guard';
import { PermissionsGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permission.decorator';
import {
  callService,
  localeOf,
  NOT_SIGNED_IN,
  User,
  userOf,
} from 'src/tracking/tracking-rpc';
import { ActorResolver } from './actor';
import {
  ChangeRoleDto,
  InvitationDto,
  InvitationLookupDto,
  InvitationTokenDto,
  InviteMemberDto,
  MemberDto,
  MembershipDto,
  MyOrganizationDto,
  ResendInvitationDto,
  SentInvitationDto,
  SuccessDto,
} from './dto/organization.dto';

const MANAGERS_ONLY = 'MANAGERS_ONLY: the signed-in user is a member, not a manager.';
const NOT_FOUND =
  'No such organization, or the signed-in user is not in it: the same answer.';

/**
 * An organization's team, seen from inside (docs/device-tracking.md §6.8):
 * any member sees who is in it, only a manager changes it.
 */
@ApiTags('Organizations')
@Controller('organizations')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class OrganizationsController {
  private readonly logger = new Logger(OrganizationsController.name);

  constructor(
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    private readonly actors: ActorResolver,
  ) {}

  @Permissions('tracking.use')
  @Get('me')
  @ApiOperation({
    summary: "The signed-in user's organization and role",
    description: 'One organization per user at most.',
  })
  @ApiResponse({ status: 200, type: MyOrganizationDto })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  async me(@Request() req: User): Promise<MyOrganizationDto> {
    return { membership: await this.actors.membership(userOf(req)) };
  }

  @Permissions('tracking.use')
  @Get(':id/members')
  @ApiOperation({ summary: "An organization's members, its first first" })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, type: [MemberDto] })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: NOT_FOUND })
  members(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<MemberDto[]> {
    return this.call('organization_members', {
      organizationId: id,
      userId: userOf(req),
    });
  }

  @Permissions('tracking.use')
  @Patch(':id/members/:userId')
  @ApiOperation({
    summary: "Change a member's role",
    description: 'An organization keeps one manager at least.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiParam({ name: 'userId', type: 'integer' })
  @ApiBody({ type: ChangeRoleDto })
  @ApiResponse({ status: 200, type: SuccessDto })
  @ApiResponse({ status: 403, description: MANAGERS_ONLY })
  @ApiResponse({ status: 404, description: 'MEMBER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'LAST_MANAGER' })
  changeRole(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseIntPipe) memberUserId: number,
    @Body() body: ChangeRoleDto,
  ): Promise<SuccessDto> {
    return this.call('organization_member_role', {
      organizationId: id,
      userId: userOf(req),
      memberUserId,
      role: body.role,
    });
  }

  @Permissions('tracking.use')
  @Delete(':id/members/:userId')
  @ApiOperation({
    summary: 'Remove a member',
    description:
      'The devices they registered stay the organization’s, and so do their entries.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiParam({ name: 'userId', type: 'integer' })
  @ApiResponse({ status: 200, type: SuccessDto })
  @ApiResponse({ status: 403, description: MANAGERS_ONLY })
  @ApiResponse({ status: 404, description: 'MEMBER_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'LAST_MANAGER' })
  removeMember(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseIntPipe) memberUserId: number,
  ): Promise<SuccessDto> {
    return this.call('organization_member_remove', {
      organizationId: id,
      userId: userOf(req),
      memberUserId,
    });
  }

  @Permissions('tracking.use')
  @Get(':id/invitations')
  @ApiOperation({
    summary: 'The invitations still waiting',
    description: 'Expired ones included, to send again.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, type: [InvitationDto] })
  @ApiResponse({ status: 403, description: MANAGERS_ONLY })
  invitations(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InvitationDto[]> {
    return this.call('organization_invitations', {
      organizationId: id,
      userId: userOf(req),
    });
  }

  @Permissions('tracking.use')
  @Post(':id/invitations')
  @ApiOperation({
    summary: 'Invite someone by e-mail',
    description:
      'The e-mail leaves in the language of the request, with a link valid 7 days. A pending invitation to the same address is replaced.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({ type: InviteMemberDto })
  @ApiResponse({ status: 201, type: SentInvitationDto })
  @ApiResponse({ status: 403, description: MANAGERS_ONLY })
  @ApiResponse({ status: 409, description: 'ALREADY_MEMBER' })
  invite(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: InviteMemberDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<SentInvitationDto> {
    return this.call('organization_invite', {
      organizationId: id,
      userId: userOf(req),
      email: body.email,
      role: body.role,
      locale: localeOf(acceptLanguage),
    });
  }

  @Permissions('tracking.use')
  @Delete(':id/invitations/:invitationId')
  @ApiOperation({ summary: 'Cancel an invitation: its link stops working' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiParam({ name: 'invitationId', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, type: SuccessDto })
  @ApiResponse({ status: 403, description: MANAGERS_ONLY })
  @ApiResponse({ status: 404, description: 'INVITATION_NOT_FOUND' })
  cancel(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
  ): Promise<SuccessDto> {
    return this.call('organization_invitation_cancel', {
      organizationId: id,
      userId: userOf(req),
      invitationId,
    });
  }

  @Permissions('tracking.use')
  @Post(':id/invitations/:invitationId/resend')
  @HttpCode(200)
  @ApiOperation({
    summary: 'A new link, valid 7 days again',
    description:
      'E-mailed unless `sendEmail` is false, which gives a link to copy. Only a hash of the token is kept, so the former link stops working either way.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiParam({ name: 'invitationId', type: 'string', format: 'uuid' })
  @ApiBody({ type: ResendInvitationDto })
  @ApiResponse({ status: 200, type: SentInvitationDto })
  @ApiResponse({ status: 403, description: MANAGERS_ONLY })
  @ApiResponse({ status: 404, description: 'INVITATION_NOT_FOUND' })
  resend(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('invitationId', ParseUUIDPipe) invitationId: string,
    @Body() body: ResendInvitationDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<SentInvitationDto> {
    return this.call('organization_invitation_resend', {
      organizationId: id,
      userId: userOf(req),
      invitationId,
      sendEmail: body.sendEmail ?? true,
      locale: localeOf(acceptLanguage),
    });
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.users, cmd, payload);
  }
}

/** The invited person's side: the token travels in the body. */
@ApiTags('Organizations')
@Controller('invitations')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class InvitationsController {
  private readonly logger = new Logger(InvitationsController.name);

  constructor(@Inject('USER_SERVICE') private readonly users: ClientProxy) {}

  @Permissions('tracking.use')
  @Post('lookup')
  @HttpCode(200)
  @ApiOperation({
    summary: 'What an invitation is, before answering it',
    description:
      'Says whether the signed-in account is the one invited, and whether it is already in an organization.',
  })
  @ApiBody({ type: InvitationTokenDto })
  @ApiResponse({ status: 200, type: InvitationLookupDto })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'INVITATION_NOT_FOUND' })
  lookup(
    @Request() req: User,
    @Body() body: InvitationTokenDto,
  ): Promise<InvitationLookupDto> {
    return this.call('invitation_lookup', {
      token: body.token,
      userId: userOf(req),
    });
  }

  @Permissions('tracking.use')
  @Post('accept')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Join the organization',
    description:
      "Only from the account whose e-mail was invited, and in no organization yet. The organization's devices are reachable at once.",
  })
  @ApiBody({ type: InvitationTokenDto })
  @ApiResponse({ status: 200, type: MembershipDto })
  @ApiResponse({ status: 403, description: 'INVITATION_FOR_ANOTHER_EMAIL' })
  @ApiResponse({ status: 404, description: 'INVITATION_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'ALREADY_IN_AN_ORGANIZATION' })
  @ApiResponse({
    status: 410,
    description: 'INVITATION_EXPIRED, or INVITATION_CLOSED once answered or cancelled',
  })
  accept(
    @Request() req: User,
    @Body() body: InvitationTokenDto,
  ): Promise<MembershipDto> {
    return this.call('invitation_accept', {
      token: body.token,
      userId: userOf(req),
    });
  }

  @Permissions('tracking.use')
  @Post('decline')
  @HttpCode(200)
  @ApiOperation({ summary: 'Decline an invitation: its link stops working' })
  @ApiBody({ type: InvitationTokenDto })
  @ApiResponse({ status: 200, type: SuccessDto })
  @ApiResponse({ status: 403, description: 'INVITATION_FOR_ANOTHER_EMAIL' })
  @ApiResponse({ status: 404, description: 'INVITATION_NOT_FOUND' })
  @ApiResponse({ status: 410, description: 'INVITATION_EXPIRED or INVITATION_CLOSED' })
  decline(
    @Request() req: User,
    @Body() body: InvitationTokenDto,
  ): Promise<SuccessDto> {
    return this.call('invitation_decline', {
      token: body.token,
      userId: userOf(req),
    });
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.users, cmd, payload);
  }
}
