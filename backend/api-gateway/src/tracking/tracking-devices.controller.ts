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
import { callService, NOT_SIGNED_IN, User, userOf } from './tracking-rpc';

type Stored = Omit<TrackedDeviceDto, 'model' | 'variant'>;

const localeOf = (acceptLanguage?: string) =>
  (acceptLanguage || 'en').split(/[,;]/)[0].trim().slice(0, 2);

/**
 * The device tracking module (docs/device-tracking.md): the signed-in
 * user's devices, designated by their code, each with its model. Someone
 * else's device answers 404, as one that does not exist.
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
  ) {}

  @Permissions('tracking.use')
  @Post()
  @ApiOperation({
    summary: 'Register a device',
    description:
      'A model, a variant of it, or both; or, without them, a device typed in by hand. The device gets a code fixed for life; two identical devices get two codes.',
  })
  @ApiBody({ type: RegisterTrackedDeviceDto })
  @ApiResponse({ status: 201, type: TrackedDeviceDto })
  @ApiResponse({
    status: 400,
    description: 'No model nor variant, or a variant of another model.',
  })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'Unknown model or variant.' })
  async register(
    @Request() req: User,
    @Body() body: RegisterTrackedDeviceDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const userId = userOf(req);
    const { typed, ...given } = body;
    const { modelId, deviceId } = await this.resolver.resolve(
      given.modelId == null && given.deviceId == null && typed
        ? { modelId: await this.modelOfTyped(typed, authorOf(req)) }
        : given,
    );
    const device = await this.call<Stored>('tracking_register_device', {
      userId,
      device: { ...given, modelId, deviceId },
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    return withModel;
  }

  @Permissions('tracking.use')
  @Get()
  @ApiOperation({
    summary: "List and search the signed-in user's devices",
    description:
      'The latest registered first. `q` looks in the code, the brand, the model, the name and the serial number.',
  })
  @ApiResponse({ status: 200, type: TrackedDevicePageDto })
  @ApiResponse({ status: 400, description: 'An invalid filter.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  async list(
    @Request() req: User,
    @Query() query: TrackedDevicesQueryDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDevicePageDto> {
    const userId = userOf(req);
    // Brands and model names live in the catalogue: matched here on the
    // models of the user's own devices, a handful.
    const ids = await this.call<number[]>('tracking_device_model_ids', {
      userId,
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
      userId,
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
    summary: 'Get one of the signed-in user’s devices',
    description:
      'By its code, typed any way: any case, with or without the dash, O for 0, I or L for 1. With the figures of its overview.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, type: TrackedDeviceDto })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device of this user.' })
  async get(
    @Request() req: User,
    @Param('code') code: string,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const device = await this.call<Stored>('tracking_get_device', {
      code,
      userId: userOf(req),
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    return withModel;
  }

  @Permissions('tracking.use')
  @Patch(':code')
  @ApiOperation({
    summary: 'Change one of the signed-in user’s devices',
    description:
      'Only the fields sent change; `null` clears the name, the serial number or the variant. A new model drops the variant of the former one. The code never changes.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiBody({ type: UpdateTrackedDeviceDto })
  @ApiResponse({ status: 200, type: TrackedDeviceDto })
  @ApiResponse({ status: 400, description: 'A variant of another model.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device of this user.' })
  async update(
    @Request() req: User,
    @Param('code') code: string,
    @Body() body: UpdateTrackedDeviceDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const userId = userOf(req);
    const changes: UpdateTrackedDeviceDto = { ...body };
    if (body.modelId != null || body.deviceId != null) {
      const current = await this.call<Stored>('tracking_get_device', {
        code,
        userId,
      });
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
      userId,
      changes,
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    return withModel;
  }

  @Permissions('tracking.use')
  @Post(':code/status')
  @ApiOperation({
    summary: 'Change the status of one of the signed-in user’s devices',
    description:
      'Recorded in its history as a status change, and the time in the status starts again. The same status changes nothing.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiBody({ type: ChangeStatusDto })
  @ApiResponse({ status: 201, type: TrackedDeviceDto })
  @ApiResponse({ status: 400, description: 'Not a status.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device of this user.' })
  async changeStatus(
    @Request() req: User,
    @Param('code') code: string,
    @Body() body: ChangeStatusDto,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<TrackedDeviceDto> {
    const device = await this.call<Stored>('tracking_change_status', {
      code,
      userId: userOf(req),
      status: body.status,
    });
    const [withModel] = await this.withModels([device], acceptLanguage);
    return withModel;
  }

  @Permissions('tracking.use')
  @Delete(':code')
  @ApiOperation({
    summary: 'Archive one of the signed-in user’s devices',
    description:
      'It leaves every list and its code no longer opens it; its history is kept, and so are its repair journeys.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, description: 'Archived.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device of this user.' })
  archive(
    @Request() req: User,
    @Param('code') code: string,
  ): Promise<{ success: true }> {
    return this.call('tracking_archive_device', {
      code,
      userId: userOf(req),
    });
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
      indicators: d.indicators,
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
