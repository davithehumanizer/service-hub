import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Logger,
  Param,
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
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { DeviceModelDto } from 'src/devices/dto/device-model.dto';
import { Author, authorOf } from 'src/auth/author';
import {
  RegisterTrackedDeviceDto,
  TypedDeviceDto,
  TrackedDeviceDto,
  TrackedDevicePageDto,
  TrackedDevicesQueryDto,
  UpdateTrackedDeviceDto,
} from './dto/tracked-device.dto';
import { ChangeStatusDto } from './dto/device-event.dto';
import {
  byWhom,
  callService,
  localeOf,
  NOT_SIGNED_IN,
  User,
} from './tracking-rpc';
import { ActorResolver } from 'src/organizations/actor';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { ErasureJournal } from 'src/retention/erasure-journal';

type Stored = Omit<TrackedDeviceDto, 'model' | 'variant' | 'space'> & {
  organizationId: string | null;
};

/**
 * The device tracking module (docs/device-tracking.md): the signed-in
 * user's devices and their organization's, designated by their code, each
 * with its model. A device out of reach answers 404, as one that does not
 * exist.
 */
@ApiTags('Device tracking')
@Controller('tracking/devices')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class TrackingDevicesController {
  private readonly logger = new Logger(TrackingDevicesController.name);

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('DEVICES_SERVICE') private readonly devices: ClientProxy,
    private readonly resolver: DeviceModelResolver,
    private readonly actors: ActorResolver,
    private readonly files: DeletedFilesService,
    private readonly journal: ErasureJournal,
  ) {}

  @Permissions('tracking.use')
  @Post()
  @ApiOperation({
    summary: 'Register a device',
    description:
      "A model, a variant of it, or both; or, without them, a device typed in by hand. The device gets a code fixed for life; two identical devices get two codes. In the organization's space, the code carries its prefix and the device starts as received.",
  })
  @ApiBody({ type: RegisterTrackedDeviceDto })
  @ApiResponse({ status: 201, type: TrackedDeviceDto })
  @ApiResponse({
    status: 400,
    description: 'No model nor variant, or a variant of another model.',
  })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({
    status: 403,
    description: 'NOT_IN_AN_ORGANIZATION, for the organization space.',
  })
  @ApiResponse({ status: 404, description: 'Unknown model or variant.' })
  async register(
    @Request() req: User,
    @Body() body: RegisterTrackedDeviceDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const actor = await this.actors.of(req);
    const { typed, space, ...given } = body;
    const byHand =
      given.modelId == null && given.deviceId == null ? typed : undefined;
    const { modelId, deviceId } = await this.resolver.resolve(
      byHand
        ? { modelId: await this.modelOfTyped(byHand, authorOf(req)) }
        : given,
    );
    const device = await this.call<Stored>('tracking_register_device', {
      actor,
      space,
      device: { ...given, modelId, deviceId },
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    this.logger.log('Device registered for tracking', {
      event: 'tracking_device_registered',
      ...byWhom(actor, withModel.space),
      code: withModel.code,
      modelEntry: byHand ? 'typed' : 'catalogue',
      modelId,
      brand: withModel.model?.brand ?? null,
      productCategory: withModel.model?.categories?.[0]?.canonicalName ?? null,
    });
    return withModel;
  }

  @Permissions('tracking.use')
  @Get()
  @ApiOperation({
    summary: "List and search the devices of one of the signed-in user's spaces",
    description:
      'The latest registered first. `q` looks in the code, the brand, the model, the name and the serial number; a whole code is found in either space.',
  })
  @ApiResponse({ status: 200, type: TrackedDevicePageDto })
  @ApiResponse({ status: 400, description: 'An invalid filter.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  async list(
    @Request() req: User,
    @Query() query: TrackedDevicesQueryDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDevicePageDto> {
    const actor = await this.actors.of(req);
    const space = query.space;
    // Brands and model names live in the catalogue: matched here on the
    // models of the space's devices, a handful.
    const ids = await this.call<number[]>('tracking_device_model_ids', {
      actor,
      space,
    });
    const models = await this.resolver.models(ids, localeOf(acceptLanguage));
    const q = query.q?.trim() || undefined;
    const needle = q?.toLowerCase();
    const qModelIds = needle
      ? models
          .filter((m) => `${m.brand} ${m.name}`.toLowerCase().includes(needle))
          .map((m) => m.id)
      : undefined;
    const modelIds = query.brand
      ? models.filter((m) => m.brand === query.brand).map((m) => m.id)
      : undefined;
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const found = await this.call<{
      items: Stored[];
      total: number;
      exactCode: string | null;
    }>('tracking_list_devices', {
      actor,
      space,
      q,
      qModelIds,
      modelIds,
      status: query.status,
      active: query.active,
      page,
      limit,
    });
    return {
      items: await this.withModels(found.items, acceptLanguage, models),
      total: found.total,
      page,
      limit,
      brands: [...new Set(models.map((m) => m.brand).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b),
      ),
      exactCode: found.exactCode,
    };
  }

  @Permissions('tracking.use')
  @Get(':code')
  @ApiOperation({
    summary: 'Get a device the signed-in user reaches',
    description:
      'By its code, typed any way: any case, with or without the dash, O for 0, I or L for 1. With the figures of its overview.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, type: TrackedDeviceDto })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device within the signed-in user’s reach.' })
  async get(
    @Request() req: User,
    @Param('code') code: string,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const device = await this.call<Stored>('tracking_get_device', {
      code,
      actor: await this.actors.of(req),
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    return withModel;
  }

  @Permissions('tracking.use')
  @Patch(':code')
  @ApiOperation({
    summary: 'Change a device the signed-in user reaches',
    description:
      'Only the fields sent change; `null` clears the name, the serial number or the variant. A new model drops the variant of the former one. `passportPublic` opens or closes its passport to anyone, at once. The code never changes.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiBody({ type: UpdateTrackedDeviceDto })
  @ApiResponse({ status: 200, type: TrackedDeviceDto })
  @ApiResponse({ status: 400, description: 'A variant of another model.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device within the signed-in user’s reach.' })
  async update(
    @Request() req: User,
    @Param('code') code: string,
    @Body() body: UpdateTrackedDeviceDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const actor = await this.actors.of(req);
    const changes: UpdateTrackedDeviceDto = { ...body };
    const newModel = body.modelId != null || body.deviceId != null;
    // Read first to tell a passport opened or closed from one left as it was.
    const current =
      newModel || body.passportPublic !== undefined
        ? await this.call<Stored>('tracking_get_device', { code, actor })
        : null;
    if (current && newModel) {
      if (body.deviceId != null) {
        // A variant of the model given, or of the device's own.
        Object.assign(
          changes,
          await this.resolver.resolve({
            modelId: body.modelId ?? current.modelId,
            deviceId: body.deviceId,
          }),
        );
      } else if (body.modelId !== current.modelId) {
        await this.resolver.resolve({ modelId: body.modelId });
        // The variant of the former model is not one of the new.
        if (body.deviceId === undefined) changes.deviceId = null;
      }
    }
    const device = await this.call<Stored>('tracking_update_device', {
      code,
      actor,
      changes,
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    if (current && device.passportPublic !== current.passportPublic) {
      this.logger.log(
        device.passportPublic ? 'Passport made public' : 'Passport made private',
        {
          event: device.passportPublic
            ? 'tracking_passport_published'
            : 'tracking_passport_unpublished',
          ...byWhom(actor, withModel.space),
          code: device.code,
        },
      );
    }
    return withModel;
  }

  @Permissions('tracking.use')
  @Post(':code/status')
  @ApiOperation({
    summary: 'Change the status of a device the signed-in user reaches',
    description:
      'Recorded in its history as a status change, and the time in the status starts again. The same status changes nothing.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiBody({ type: ChangeStatusDto })
  @ApiResponse({ status: 201, type: TrackedDeviceDto })
  @ApiResponse({ status: 400, description: 'Not a status.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device within the signed-in user’s reach.' })
  async changeStatus(
    @Request() req: User,
    @Param('code') code: string,
    @Body() body: ChangeStatusDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const actor = await this.actors.of(req);
    // Read first: the same status changes nothing, and is no change to log.
    const before = await this.call<Stored>('tracking_get_device', {
      code,
      actor,
    });
    const device = await this.call<Stored>('tracking_change_status', {
      code,
      actor,
      status: body.status,
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    if (device.status !== before.status) {
      this.logger.log('Tracked device status changed', {
        event: 'tracking_status_changed',
        ...byWhom(actor, withModel.space),
        code: device.code,
        fromStatus: before.status,
        toStatus: device.status,
      });
    }
    return withModel;
  }

  @Permissions('tracking.use')
  @Delete(':code')
  @ApiOperation({
    summary: 'Archive a device the signed-in user reaches',
    description:
      'It leaves every list and its code no longer opens it; its history is kept, and so are its repair journeys.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, description: 'Archived.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device within the signed-in user’s reach.' })
  async archive(
    @Request() req: User,
    @Param('code') code: string,
  ): Promise<{ success: true }> {
    return this.call('tracking_archive_device', {
      code,
      actor: await this.actors.of(req),
    });
  }

  @Permissions('tracking.use')
  @Delete(':code/permanently')
  @ApiOperation({
    summary: 'Delete one of the signed-in user’s own devices for good',
    description:
      'Archived or not, with its whole history, its files and its transfers. An organization’s devices are archived only.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, description: 'Deleted.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'Not one of the signed-in user’s own devices.' })
  async deletePermanently(
    @Request() req: User,
    @Param('code') code: string,
  ): Promise<{ success: true }> {
    const actor = await this.actors.of(req);
    const { id, storageKeys } = await this.call<{ id: string; storageKeys: string[] }>(
      'tracking_delete_device',
      { code, actor },
    );
    await this.journal.record({ device: id });
    await this.files.delete(storageKeys);
    this.logger.log('Tracked device deleted', {
      event: 'tracking_device_deleted',
      ...byWhom(actor, 'personal'),
      code,
    });
    return { success: true };
  }

  /** As a repair journey's typed device: the catalogue's, or a new one. */
  private async modelOfTyped(
    typed: TypedDeviceDto,
    author: Author,
  ): Promise<number> {
    const { model } = await this.call<{ model: { id: number } }>(
      'create_device_model',
      {
        model: {
          brand: typed.brand,
          name: typed.name,
          categories: typed.categoryId ? [typed.categoryId] : [],
        },
        author,
      },
      this.devices,
    );
    return model.id;
  }

  private async withModels(
    devices: Stored[],
    acceptLanguage?: string,
    known?: DeviceModelDto[],
  ): Promise<TrackedDeviceDto[]> {
    const [models, variants] = await Promise.all([
      known ??
        this.resolver.models(
          devices.map((d) => d.modelId).filter((id) => id != null),
          localeOf(acceptLanguage),
        ),
      this.resolver.variants(
        devices.map((d) => d.deviceId).filter((id) => id != null),
      ),
    ]);
    const byId = new Map(models.map((m) => [m.id, m]));
    const variantById = new Map(variants.map((v) => [v.device_id, v]));
    return devices.map((d) => ({
      id: d.id,
      code: d.code,
      space: d.organizationId ? 'organization' : 'personal',
      modelId: d.modelId,
      deviceId: d.deviceId,
      nickname: d.nickname,
      serialNumber: d.serialNumber,
      status: d.status,
      statusChangedAt: d.statusChangedAt,
      visualCondition: d.visualCondition,
      usageIntensity: d.usageIntensity,
      acquiredAt: d.acquiredAt,
      createdAt: d.createdAt,
      passportPublic: d.passportPublic,
      indicators: d.indicators,
      transfer: d.transfer,
      interventions: d.interventions,
      lastInterventionAt: d.lastInterventionAt,
      model: byId.get(d.modelId) ?? null,
      variant: (d.deviceId != null && variantById.get(d.deviceId)) || null,
    }));
  }

  private call<T>(
    cmd: string,
    payload: object,
    client: ClientProxy = this.ownership,
  ): Promise<T> {
    return callService<T>(this.logger, client, cmd, payload);
  }
}
