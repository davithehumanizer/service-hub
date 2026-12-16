import {
  Controller,
  Get,
  Headers,
  Inject,
  Logger,
  Param,
  ParseUUIDPipe,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { DeviceModelResolver } from 'src/devices/device-model-resolver.service';
import { StorageService } from 'src/storage/storage.service';
import { callService, localeOf } from './tracking-rpc';
import { FILE_HEADERS } from './tracking-attachments.controller';
import { PassportDto, PassportEntryDto } from './dto/passport.dto';

type Stored = Omit<
  PassportDto,
  'brand' | 'model' | 'category' | 'image' | 'entries'
> & {
  modelId: number | null;
  entries: PassportEntryDto[];
};

const NOT_PUBLIC =
  'PASSPORT_NOT_FOUND: no such code, a private passport or an archived device, alike.';

/**
 * Public passports (docs/device-tracking.md §6.14): the one part of device
 * tracking read without an account, which its QR label opens. No guard: what
 * goes out is the list ownership-service builds, field by field.
 */
@ApiTags('Device passport')
@Controller('passports')
export class PassportsController {
  private readonly logger = new Logger(PassportsController.name);

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    @Inject('USER_SERVICE') private readonly users: ClientProxy,
    private readonly resolver: DeviceModelResolver,
    private readonly storage: StorageService,
  ) {}

  @Get(':code')
  @ApiOperation({
    summary: "Read a device's public passport",
    description:
      'Without an account, once its holder made it public: the device, its status and its history, with neither cost, note, duration, PDF, serial number, name nor person.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, type: PassportDto })
  @ApiResponse({ status: 404, description: NOT_PUBLIC })
  async get(
    @Param('code') code: string,
    @Headers('accept-language') acceptLanguage?: string,
  ): Promise<PassportDto> {
    const passport = await this.call<Stored>(this.ownership, 'passport_get', {
      code,
    });
    const verifiers = [
      ...new Set(passport.entries.map((e) => e.verifiedBy).filter(Boolean)),
    ];
    const [models, names] = await Promise.all([
      passport.modelId != null
        ? this.resolver.models([passport.modelId], localeOf(acceptLanguage))
        : [],
      verifiers.length
        ? this.call<Record<string, string>>(this.users, 'organization_names', {
            ids: verifiers,
          })
        : {},
    ]);
    const model = models[0];
    this.logger.log('Public passport viewed', {
      event: 'tracking_passport_viewed',
      category: 'device_tracking',
      code: passport.code,
      deviceStatus: passport.status,
      interventions: passport.interventions,
    });
    return {
      code: passport.code,
      brand: model?.brand || null,
      model: model?.name || null,
      category: model?.categories[0]?.name || null,
      image: model?.thumbnail || null,
      status: passport.status,
      visualCondition: passport.visualCondition,
      acquiredYear: passport.acquiredYear,
      interventions: passport.interventions,
      partsReplaced: passport.partsReplaced,
      entries: passport.entries.map((e) => ({
        type: e.type,
        occurredAt: e.occurredAt,
        description: e.description,
        status: e.status,
        journey: e.journey,
        parts: e.parts,
        source: e.source,
        verifiedBy: (e.verifiedBy && names[e.verifiedBy]) || null,
        photos: e.photos,
      })),
    };
  }

  @Get(':code/photos/:id')
  @ApiOperation({
    summary: "Read a photo of a public passport's history",
    description: 'Never a PDF. Served as stored, never sniffed nor framed.',
  })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'The photo.' })
  @ApiResponse({ status: 400, description: 'Not an id.' })
  @ApiResponse({ status: 404, description: NOT_PUBLIC })
  async photo(
    @Param('code') code: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const ref = await this.call<{ storageKey: string; mimeType: string }>(
      this.ownership,
      'passport_photo',
      { code, id },
    );
    const bytes = await this.storage.getFile(ref.storageKey);
    // Not kept: turning the passport private closes it at once. Shown as an
    // <img> by the site, on another origin, as /api/uploads's images are.
    res.set({ ...FILE_HEADERS, 'Cross-Origin-Resource-Policy': 'cross-origin' });
    return new StreamableFile(bytes, {
      type: ref.mimeType,
      length: bytes.length,
      disposition: 'inline',
    });
  }

  private call<T>(client: ClientProxy, cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, client, cmd, payload);
  }
}
