import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Logger,
  Param,
  ParseUUIDPipe,
  Post,
  Request,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import { FlexibleAuthGuard } from 'src/auth/flexible-auth.guard';
import { PermissionsGuard } from 'src/auth/permission.guard';
import { Permissions } from 'src/auth/permission.decorator';
import { StorageService } from 'src/storage/storage.service';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { PRIVATE_FOLDER } from 'src/storage/private-uploads';
import {
  attachmentsUploadOptions,
  extensionForMimeType,
  MAX_ATTACHMENTS,
} from 'src/common/upload.constraints';
import {
  AddAttachmentsDto,
  DeviceAttachmentDto,
} from './dto/device-event.dto';
import {
  callService,
  deleteFiles,
  NOT_SIGNED_IN,
  User,
} from './tracking-rpc';
import { ActorResolver } from 'src/organizations/actor';

/** Never under /api/uploads, which refuses this folder. */
export const ATTACHMENTS_FOLDER = `${PRIVATE_FOLDER}/tracking`;

const NO_ATTACHMENT = 'No such attachment of a device of this user.';

/**
 * Multer reads a file name as Latin-1; browsers send UTF-8, so "é" would come
 * as "Ã©". A name that is not such a misreading is kept as it came.
 */
export const nameOf = (file: Express.Multer.File): string => {
  const name = file.originalname;
  if (/[^\x00-\xff]/.test(name)) return name;
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  return utf8.includes('\uFFFD') ? name : utf8;
};

/** `inline`, with the name as typed and an ASCII fallback. */
export const dispositionOf = (name: string): string => {
  const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `inline; filename="${ascii}"; filename*=UTF-8''${encoded}`;
};

/** A stored file is never sniffed, run nor framed, and no copy is kept. */
export const FILE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'",
  'X-Frame-Options': 'DENY',
  'Cache-Control': 'private, no-store',
};

/**
 * A tracked device's photos and PDFs (docs/device-tracking.md §6.10). The
 * files are private: stored under a folder `/api/uploads` refuses, and read
 * here only after the service has found them on a device of this user.
 */
@ApiTags('Device tracking')
@Controller('tracking')
@UseGuards(FlexibleAuthGuard, PermissionsGuard)
export class TrackingAttachmentsController {
  private readonly logger = new Logger(TrackingAttachmentsController.name);

  constructor(
    @Inject('OWNERSHIP_SERVICE') private readonly ownership: ClientProxy,
    private readonly storage: StorageService,
    private readonly actors: ActorResolver,
    private readonly files: DeletedFilesService,
  ) {}

  @Permissions('tracking.use')
  @Post('devices/:code/attachments')
  @UseInterceptors(
    FilesInterceptor('files', MAX_ATTACHMENTS, attachmentsUploadOptions),
  )
  @ApiOperation({
    summary: 'Attach photos or PDFs to a device or to one of its events',
    description:
      'JPEG, PNG, WebP or PDF, 10 MB each, 10 per call and 10 per event. Only the author of an event may attach to it.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          items: { type: 'string', format: 'binary' },
        },
        eventId: { type: 'string', format: 'uuid' },
      },
    },
  })
  @ApiResponse({ status: 201, type: [DeviceAttachmentDto] })
  @ApiResponse({
    status: 400,
    description:
      'No file, a type other than JPEG, PNG, WebP or PDF, more than 10 files, or an event already holding 10.',
  })
  @ApiResponse({
    status: 403,
    description: `${NOT_SIGNED_IN} Or not the author of the event.`,
  })
  @ApiResponse({ status: 404, description: 'No such device or event of this user.' })
  @ApiResponse({ status: 413, description: 'A file over 10 MB.' })
  async add(
    @Request() req: User,
    @Param('code') code: string,
    @UploadedFiles() files: Express.Multer.File[],
    @Body() body: AddAttachmentsDto,
  ): Promise<DeviceAttachmentDto[]> {
    const actor = await this.actors.of(req);
    if (!files?.length) throw new BadRequestException('No file to attach');
    const stored: {
      storageKey: string;
      mimeType: string;
      originalName: string;
      sizeBytes: number;
    }[] = [];
    try {
      for (const file of files) {
        // The URL it returns is ignored: this folder is not served.
        const { key, size } = await this.storage.uploadFile(file.buffer, {
          folder: ATTACHMENTS_FOLDER,
          filename: `${randomUUID()}${extensionForMimeType(file.mimetype)}`,
          mimeType: file.mimetype,
        });
        stored.push({
          storageKey: key,
          mimeType: file.mimetype,
          originalName: nameOf(file),
          sizeBytes: size,
        });
      }
      return await this.call('tracking_add_attachments', {
        code,
        actor,
        eventId: body.eventId ?? null,
        files: stored,
      });
    } catch (error) {
      // Refused, or not all written: none of them is kept.
      await deleteFiles(
        this.logger,
        this.storage,
        stored.map((f) => f.storageKey),
      );
      throw error;
    }
  }

  @Permissions('tracking.use')
  @Get('devices/:code/attachments')
  @ApiOperation({
    summary: 'List a device’s attachments',
    description: 'The latest first, each with the event it belongs to.',
  })
  @ApiParam({ name: 'code', type: 'string', example: 'SH-7K3F9Q' })
  @ApiResponse({ status: 200, type: [DeviceAttachmentDto] })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: 'No such device within the signed-in user’s reach.' })
  async list(
    @Request() req: User,
    @Param('code') code: string,
  ): Promise<DeviceAttachmentDto[]> {
    return this.call('tracking_attachments', {
      code,
      actor: await this.actors.of(req),
    });
  }

  @Permissions('tracking.use')
  @Get('attachments/:id')
  @ApiOperation({
    summary: 'Read an attachment’s file',
    description:
      'Served with the type it was stored with, never sniffed nor framed.',
  })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'The file.' })
  @ApiResponse({ status: 400, description: 'Not an id.' })
  @ApiResponse({ status: 403, description: NOT_SIGNED_IN })
  @ApiResponse({ status: 404, description: NO_ATTACHMENT })
  async file(
    @Request() req: User,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const ref = await this.call<{
      storageKey: string;
      mimeType: string;
      originalName: string;
    }>('tracking_attachment_file', { id, actor: await this.actors.of(req) });
    const bytes = await this.storage.getFile(ref.storageKey);
    // The headers /api/uploads sets, and no copy kept after a transfer.
    res.set(FILE_HEADERS);
    return new StreamableFile(bytes, {
      type: ref.mimeType,
      length: bytes.length,
      disposition: dispositionOf(ref.originalName),
    });
  }

  @Permissions('tracking.use')
  @Delete('attachments/:id')
  @ApiOperation({
    summary: 'Remove an attachment',
    description: 'Only who added it may. Its file goes with it.',
  })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Removed.' })
  @ApiResponse({ status: 400, description: 'Not an id.' })
  @ApiResponse({
    status: 403,
    description: `${NOT_SIGNED_IN} Or not who added it.`,
  })
  @ApiResponse({ status: 404, description: NO_ATTACHMENT })
  async remove(
    @Request() req: User,
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<{ success: true }> {
    const { storageKey } = await this.call<{ storageKey: string }>(
      'tracking_delete_attachment',
      { id, actor: await this.actors.of(req) },
    );
    await this.files.delete([storageKey]);
    return { success: true };
  }

  private call<T>(cmd: string, payload: object): Promise<T> {
    return callService<T>(this.logger, this.ownership, cmd, payload);
  }
}
