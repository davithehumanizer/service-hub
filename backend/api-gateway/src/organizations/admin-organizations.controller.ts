import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Logger,
  Param,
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
  User,
  userOf,
} from 'src/tracking/tracking-rpc';
import {
  AdminOrganizationDto,
  CreatedOrganizationDto,
  CreateOrganizationDto,
  InviteManagerDto,
  OrganizationDto,
  RenameOrganizationDto,
  SentInvitationDto,
} from './dto/organization.dto';

const ADMINS_ONLY = 'Without `organization.admin`.';

/**
 * The Service Hub administrator creates organizations and invites their
 * first manager, without reaching their devices (docs/device-tracking.md §5).
 */
@ApiTags('Organizations (admin)')
@Controller('admin/organizations')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class AdminOrganizationsController {
  private readonly logger = new Logger(AdminOrganizationsController.name);

  constructor(@Inject('USER_SERVICE') private readonly users: ClientProxy) {}

  @Permissions('organization.admin')
  @Get()
  @ApiOperation({
    summary: 'Every organization',
    description: 'With its members count, its managers and its pending invitations.',
  })
  @ApiResponse({ status: 200, type: [AdminOrganizationDto] })
  @ApiResponse({ status: 403, description: ADMINS_ONLY })
  list(): Promise<AdminOrganizationDto[]> {
    return this.call('organizations_list', {});
  }

  @Permissions('organization.admin')
  @Post()
  @ApiOperation({
    summary: 'Create an organization and invite its first manager',
    description:
      'The code prefixes its devices’ codes and never changes. The invitation e-mail leaves in the language of the request.',
  })
  @ApiBody({ type: CreateOrganizationDto })
  @ApiResponse({ status: 201, type: CreatedOrganizationDto })
  @ApiResponse({ status: 400, description: 'ORGANIZATION_CODE_INVALID' })
  @ApiResponse({ status: 403, description: ADMINS_ONLY })
  @ApiResponse({ status: 409, description: 'ORGANIZATION_CODE_TAKEN' })
  create(
    @Request() req: User,
    @Body() body: CreateOrganizationDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<CreatedOrganizationDto> {
    return this.call('organization_create', {
      name: body.name,
      code: body.code,
      managerEmail: body.managerEmail,
      userId: userOf(req),
      locale: localeOf(acceptLanguage),
    });
  }

  @Permissions('organization.admin')
  @Patch(':id')
  @ApiOperation({ summary: 'Rename an organization', description: 'Its code stays.' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({ type: RenameOrganizationDto })
  @ApiResponse({ status: 200, type: OrganizationDto })
  @ApiResponse({ status: 403, description: ADMINS_ONLY })
  @ApiResponse({ status: 404, description: 'Organization not found' })
  rename(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RenameOrganizationDto,
  ): Promise<OrganizationDto> {
    return this.call('organization_rename', {
      organizationId: id,
      name: body.name,
    });
  }

  @Permissions('organization.admin')
  @Post(':id/invitations')
  @ApiOperation({
    summary: 'Invite a manager again',
    description:
      'When the first one never came: a pending invitation to the same address is replaced.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({ type: InviteManagerDto })
  @ApiResponse({ status: 201, type: SentInvitationDto })
  @ApiResponse({ status: 403, description: ADMINS_ONLY })
  @ApiResponse({ status: 404, description: 'Organization not found' })
  @ApiResponse({ status: 409, description: 'ALREADY_MEMBER' })
  invite(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: InviteManagerDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<SentInvitationDto> {
    return this.call('organization_admin_invite', {
      organizationId: id,
      userId: userOf(req),
      email: body.email,
      locale: localeOf(acceptLanguage),
    });
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.users, cmd, payload);
  }
}
