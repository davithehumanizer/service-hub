import {
  Body,
  Controller,
  Get,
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
import { callService, User, userOf } from 'src/tracking/tracking-rpc';
import {
  ApprovedOrganizationRequestDto,
  ApproveOrganizationRequestDto,
  CodeAvailabilityDto,
  CodeAvailabilityQueryDto,
  MyOrganizationRequestDto,
  OrganizationRequestDto,
  PendingOrganizationRequestDto,
  RejectedOrganizationRequestDto,
  RejectOrganizationRequestDto,
  SubmitOrganizationRequestDto,
} from './dto/organization-request.dto';

const NOT_ALLOWED = 'Not signed in, or without `organization.request`.';
const ADMINS_ONLY = 'Without `organization.admin`.';
const CODE_REFUSALS =
  'ORGANIZATION_CODE_TAKEN: an organization has it. ORGANIZATION_CODE_REQUESTED: another request waits for it.';

/**
 * Asking for an organization, which an administrator creates
 * (docs/device-tracking.md §6.16): open to any account in none.
 */
@ApiTags('Organizations')
@Controller('organization-requests')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class OrganizationRequestsController {
  private readonly logger = new Logger(OrganizationRequestsController.name);

  constructor(@Inject('USER_SERVICE') private readonly users: ClientProxy) {}

  @Permissions('organization.request')
  @Get('mine')
  @ApiOperation({
    summary: "The signed-in user's request",
    description:
      'The pending one, or the last one refused with its reason; and what their repairer profile already says, to fill a new one with.',
  })
  @ApiResponse({ status: 200, type: MyOrganizationRequestDto })
  @ApiResponse({ status: 403, description: NOT_ALLOWED })
  async mine(@Request() req: User): Promise<MyOrganizationRequestDto> {
    return this.call('organization_request_mine', { userId: userOf(req) });
  }

  @Permissions('organization.request')
  @Get('code-availability')
  @ApiOperation({
    summary: 'Whether a code can be asked for',
    description: 'Checked again when the request is sent.',
  })
  @ApiResponse({ status: 200, type: CodeAvailabilityDto })
  @ApiResponse({ status: 403, description: NOT_ALLOWED })
  codeAvailability(@Query() query: CodeAvailabilityQueryDto): Promise<CodeAvailabilityDto> {
    return this.call('organization_request_code', { code: query.code });
  }

  @Permissions('organization.request')
  @Post()
  @ApiOperation({
    summary: 'Ask for an organization',
    description:
      'Every administrator is told by e-mail, in their language. One pending request per account, and none from a member of an organization.',
  })
  @ApiBody({ type: SubmitOrganizationRequestDto })
  @ApiResponse({ status: 201, type: OrganizationRequestDto })
  @ApiResponse({ status: 400, description: 'ORGANIZATION_CODE_INVALID' })
  @ApiResponse({ status: 403, description: NOT_ALLOWED })
  @ApiResponse({
    status: 409,
    description: `ALREADY_IN_AN_ORGANIZATION. REQUEST_ALREADY_PENDING. ${CODE_REFUSALS}`,
  })
  async submit(
    @Request() req: User,
    @Body() body: SubmitOrganizationRequestDto,
  ): Promise<OrganizationRequestDto> {
    const userId = userOf(req);
    const request = await this.call<OrganizationRequestDto>('organization_request_submit', {
      userId,
      name: body.name,
      code: body.code,
      type: body.type,
      city: body.city,
      website: body.website,
      vatNumber: body.vatNumber,
      message: body.message,
    });
    this.logger.log('Organization requested', {
      event: 'tracking_organization_requested',
      category: 'device_tracking',
      userId,
      requestId: request.id,
      organizationCode: request.code,
      organizationType: request.type,
    });
    return request;
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.users, cmd, payload);
  }
}

/** The administrator decides (docs/device-tracking.md §6.16). */
@ApiTags('Organizations (admin)')
@Controller('admin/organization-requests')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class AdminOrganizationRequestsController {
  private readonly logger = new Logger(AdminOrganizationRequestsController.name);

  constructor(@Inject('USER_SERVICE') private readonly users: ClientProxy) {}

  @Permissions('organization.admin')
  @Get()
  @ApiOperation({ summary: 'Pending requests', description: 'Oldest first, with who asked.' })
  @ApiResponse({ status: 200, type: [PendingOrganizationRequestDto] })
  @ApiResponse({ status: 403, description: ADMINS_ONLY })
  pending(): Promise<PendingOrganizationRequestDto[]> {
    return this.call('organization_requests_pending', {});
  }

  @Permissions('organization.admin')
  @Post(':id/approve')
  @ApiOperation({
    summary: 'Create the organization asked for',
    description:
      'Its author becomes its manager, without an invitation, and is told by e-mail. The name and the code may be corrected first; the code never changes after.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({ type: ApproveOrganizationRequestDto })
  @ApiResponse({ status: 201, type: ApprovedOrganizationRequestDto })
  @ApiResponse({ status: 400, description: 'ORGANIZATION_CODE_INVALID' })
  @ApiResponse({ status: 403, description: ADMINS_ONLY })
  @ApiResponse({ status: 404, description: 'REQUEST_NOT_FOUND' })
  @ApiResponse({
    status: 409,
    description: `REQUEST_CLOSED: already decided. ALREADY_IN_AN_ORGANIZATION: its author joined one meanwhile. ${CODE_REFUSALS}`,
  })
  async approve(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ApproveOrganizationRequestDto,
  ): Promise<ApprovedOrganizationRequestDto> {
    const userId = userOf(req);
    const approved = await this.call<ApprovedOrganizationRequestDto>(
      'organization_request_approve',
      { requestId: id, userId, name: body.name, code: body.code },
    );
    this.logger.log('Organization request approved', {
      event: 'tracking_organization_request_approved',
      category: 'device_tracking',
      userId,
      requestId: id,
      organizationCode: approved.organization.code,
      organizationType: approved.request.type,
      emailSent: approved.emailSent,
    });
    return approved;
  }

  @Permissions('organization.admin')
  @Post(':id/reject')
  @ApiOperation({
    summary: 'Refuse a request',
    description: 'Its author is told by e-mail, with the reason if one is given, and may ask again.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({ type: RejectOrganizationRequestDto })
  @ApiResponse({ status: 201, type: RejectedOrganizationRequestDto })
  @ApiResponse({ status: 403, description: ADMINS_ONLY })
  @ApiResponse({ status: 404, description: 'REQUEST_NOT_FOUND' })
  @ApiResponse({ status: 409, description: 'REQUEST_CLOSED: already decided.' })
  async reject(
    @Request() req: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectOrganizationRequestDto,
  ): Promise<RejectedOrganizationRequestDto> {
    const userId = userOf(req);
    const rejected = await this.call<RejectedOrganizationRequestDto>(
      'organization_request_reject',
      { requestId: id, userId, reason: body.reason },
    );
    this.logger.log('Organization request rejected', {
      event: 'tracking_organization_request_rejected',
      category: 'device_tracking',
      userId,
      requestId: id,
      organizationCode: rejected.request.code,
      organizationType: rejected.request.type,
      emailSent: rejected.emailSent,
    });
    return rejected;
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.users, cmd, payload);
  }
}
