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
  callService,
  deleteFiles,
  NOT_SIGNED_IN,
  User,
  userOf,
} from './tracking-rpc';

const NO_DEVICE = 'No such device of this user.';

/**
 * A tracked device's history (docs/device-tracking.md §6.4 to §6.6): the
 * interventions its holder enters, and what the system records.
 */
@ApiTags('Device tracking')
@Controller('tracking')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class TrackingEventsController {
  private readonly logger = new Logger(TrackingEventsController.name);

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    private readonly storage: StorageService,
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
  add(
    @Request() req: User,
    @Param('code') code: string,
    @Body() body: CreateDeviceEventDto,
  ): Promise<DeviceEventDto> {
    return this.call('tracking_add_event', {
      code,
      userId: userOf(req),
      event: body,
    });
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
  timeline(
    @Request() req: User,
    @Param('code') code: string,
    @Query() query: TimelineQueryDto,
  ): Promise<TimelinePageDto> {
    return this.call('tracking_timeline', {
      code,
      userId: userOf(req),
      query: { type: query.type, source: query.source, offset: query.offset },
    });
  }

  @Permissions('tracking.use')
  @Patch('events/:id')
  @ApiOperation({
    summary: 'Change an intervention',
    description:
      'Only its author may, and never a system entry. Only the fields sent change; `null` clears one, and `parts` replaces them all. It then shows as edited.',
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
    description: `${NOT_SIGNED_IN} Or not its author, or a system entry.`,
  })
  @ApiResponse({ status: 404, description: 'No such event of this user.' })
  update(
    @Request() req: User,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateDeviceEventDto,
  ): Promise<DeviceEventDto> {
    return this.call('tracking_update_event', {
      id,
      userId: userOf(req),
      changes: body,
    });
  }

  @Permissions('tracking.use')
  @Delete('events/:id')
  @ApiOperation({
    summary: 'Delete an intervention',
    description:
      'Only its author may, and never a system entry. Its attachments go with it.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Deleted.' })
  @ApiResponse({ status: 400, description: 'Not an id.' })
  @ApiResponse({
    status: 403,
    description: `${NOT_SIGNED_IN} Or not its author, or a system entry.`,
  })
  @ApiResponse({ status: 404, description: 'No such event of this user.' })
  async remove(
    @Request() req: User,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ success: true }> {
    const { storageKeys, ...result } = await this.call<{
      success: true;
      storageKeys: string[];
    }>('tracking_delete_event', { id, userId: userOf(req) });
    await deleteFiles(this.logger, this.storage, storageKeys ?? []);
    return result;
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.ownership, cmd, payload);
  }
}
