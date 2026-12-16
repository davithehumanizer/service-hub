import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Logger,
  Param,
  ParseUUIDPipe,
  Patch,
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
import {
  CreateDeviceEventDto,
  DeviceEventDto,
  TimelinePageDto,
  TimelineQueryDto,
  UpdateDeviceEventDto,
} from './dto/device-event.dto';
import { StorageService } from 'src/storage/storage.service';
import {
  byWhom,
  callService,
  deleteFiles,
  NOT_SIGNED_IN,
  REUSED_PARTS,
  User,
} from './tracking-rpc';
import { ActorResolver } from 'src/organizations/actor';

/** A holder, as ownership-service records a transfer: one of the two. */
type Holder = { userId?: number; organizationId?: string };
/** A device as it stands, for its status. */
type Held = { code: string; status: string };

const NO_DEVICE = 'No such device within the signed-in user’s reach.';

/**
 * A tracked device's history (docs/device-tracking.md §6.4 to §6.6): the
 * interventions its holder enters, a person or an organization's members,
 * and what the system records.
 */
@ApiTags('Device tracking')
@Controller('tracking')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class TrackingEventsController {
  private readonly logger = new Logger(TrackingEventsController.name);

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    private readonly storage: StorageService,
    private readonly actors: ActorResolver,
  ) {}

  @Permissions('tracking.use')
  @Post('devices/:code/events')
  @ApiOperation({
    summary: 'Add an intervention to a device’s history',
    description:
      'The source is deduced, never sent: what a person enters of their own device is user-reported. With `status`, the device changes status after it, and the change is recorded too.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiBody({ type: CreateDeviceEventDto })
  @ApiResponse({ status: 201, type: DeviceEventDto })
  @ApiResponse({
    status: 400,
    description: 'A date later than tomorrow, or an invalid field.',
  })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: NO_DEVICE })
  async add(
    @Request() req: User,
    @Param('code') code: string,
    @Body() body: CreateDeviceEventDto,
  ): Promise<DeviceEventDto> {
    const actor = await this.actors.of(req);
    // Read first when it may change the status: the same one is no change.
    const before = body.status
      ? await this.call<Held>('tracking_get_device', { code, actor })
      : null;
    const event = await this.call<DeviceEventDto>('tracking_add_event', {
      code,
      actor,
      event: body,
    });
    const parts = body.parts ?? [];
    // An organization's entries are the verified ones.
    const space = event.source === 'verified' ? 'organization' : 'personal';
    this.logger.log('Intervention added to a tracked device', {
      event: 'tracking_event_added',
      ...byWhom(actor, space),
      eventType: event.type,
      parts: parts.length,
      partsReused: parts.filter((p) => REUSED_PARTS.includes(p.condition ?? ''))
        .length,
    });
    if (before && body.status !== before.status) {
      this.logger.log('Tracked device status changed', {
        event: 'tracking_status_changed',
        ...byWhom(actor, space),
        code: before.code,
        fromStatus: before.status,
        toStatus: body.status,
      });
    }
    return event;
  }

  @Permissions('tracking.use')
  @Get('devices/:code/timeline')
  @ApiOperation({
    summary: 'Read a device’s history',
    description:
      'The latest first, by the day it happened, 20 at a time. The purchase date is not an entry: it comes with the device.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, type: TimelinePageDto })
  @ApiResponse({ status: 400, description: 'An invalid filter.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: NO_DEVICE })
  async timeline(
    @Request() req: User,
    @Param('code') code: string,
    @Query() query: TimelineQueryDto,
  ): Promise<TimelinePageDto> {
    const actor = await this.actors.of(req);
    const page = await this.call<TimelinePageDto>('tracking_timeline', {
      code,
      actor,
      query: { type: query.type, source: query.source, offset: query.offset },
    });
    return { ...page, items: await this.withParties(page.items, actor.userId) };
  }

  /**
   * A transfer's holders, as the reader may see them: an organization by its
   * name, the reader as themself, anyone else as a private owner.
   */
  private async withParties(
    items: DeviceEventDto[],
    userId: number,
  ): Promise<DeviceEventDto[]> {
    const transfers = items.filter((e) => e.type === 'transferred' && e.data);
    if (!transfers.length) return items;
    const ids = [
      ...new Set(
        transfers.flatMap((e) =>
          [e.data?.from, e.data?.to].map((h) => (h as Holder | undefined)?.organizationId),
        ),
      ),
    ].filter((id): id is string => !!id);
    const names = ids.length
      ? await callService<Record<string, string>>(
          this.logger,
          this.users,
          'organization_names',
          { ids },
        ).catch(() => ({}) as Record<string, string>)
      : {};
    const party = (holder?: Holder) =>
      holder?.organizationId
        ? { kind: 'organization', name: names[holder.organizationId] ?? null }
        : { kind: holder?.userId === userId ? 'you' : 'person' };
    return items.map((e) =>
      e.type === 'transferred' && e.data
        ? {
            ...e,
            data: {
              from: party(e.data.from as Holder),
              to: party(e.data.to as Holder),
              status: e.data.status ?? null,
            },
          }
        : e,
    );
  }

  @Permissions('tracking.use')
  @Patch('events/:id')
  @ApiOperation({
    summary: 'Change an intervention',
    description:
      'Its author, or a manager of the organization holding the device, and never a system entry. Only the fields sent change; `null` clears one, and `parts` replaces them all. It then shows as edited.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiBody({ type: UpdateDeviceEventDto })
  @ApiResponse({ status: 200, type: DeviceEventDto })
  @ApiResponse({
    status: 400,
    description: 'Not an id, a date later than tomorrow, or an invalid field.',
  })
  @ApiResponse({
    status: 403,
    description: `${NOT_SIGNED_IN} Or neither its author nor a manager, or a system entry.`,
  })
  @ApiResponse({ status: 404, description: 'No such event of this user.' })
  async update(
    @Request() req: User,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateDeviceEventDto,
  ): Promise<DeviceEventDto> {
    return this.call('tracking_update_event', {
      id,
      actor: await this.actors.of(req),
      changes: body,
    });
  }

  @Permissions('tracking.use')
  @Delete('events/:id')
  @ApiOperation({
    summary: 'Delete an intervention',
    description:
      'Its author, or a manager of the organization holding the device, and never a system entry. Its attachments go with it.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Deleted.' })
  @ApiResponse({ status: 400, description: 'Not an id.' })
  @ApiResponse({
    status: 403,
    description: `${NOT_SIGNED_IN} Or neither its author nor a manager, or a system entry.`,
  })
  @ApiResponse({ status: 404, description: 'No such event of this user.' })
  async remove(
    @Request() req: User,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ success: true }> {
    const { storageKeys, ...result } = await this.call<{
      success: true;
      storageKeys: string[];
    }>('tracking_delete_event', { id, actor: await this.actors.of(req) });
    await deleteFiles(this.logger, this.storage, storageKeys ?? []);
    return result;
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.ownership, cmd, payload);
  }
}
