import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DEVICE_STATUSES } from './tracked-device.dto';

/** What a holder may enter (docs/device-tracking.md §2.3). */
export const INTERVENTION_TYPES = [
  'inspection',
  'repair',
  'part_replacement',
  'maintenance',
  'software_update',
  'upgrade',
  'issue',
  'quality_check',
  'resale_preparation',
  'other',
] as const;

/** Recorded by the system, never entered. */
export const SYSTEM_EVENT_TYPES = [
  'registered',
  'status_changed',
  'transferred',
] as const;

export const EVENT_TYPES = [...INTERVENTION_TYPES, ...SYSTEM_EVENT_TYPES];

export const EVENT_SOURCES = ['verified', 'user_reported', 'system'] as const;

export const PART_CONDITIONS = ['new', 'reused', 'refurbished'] as const;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Absent, or a value: null would erase what is required.
const Optional = () => ValidateIf((_, value) => value !== undefined);
// Absent, null to clear, or a value.
const Clearable = () => ValidateIf((_, value) => value != null);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class DevicePartDto {
  static name = 'DeviceEvent.Part';

  @ApiProperty({ example: 'Screen (OEM)' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({ nullable: true, type: String, example: '661-26355' })
  @Clearable()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  partNumber?: string | null;

  @ApiPropertyOptional({ enum: PART_CONDITIONS, nullable: true })
  @Clearable()
  @IsIn(PART_CONDITIONS)
  condition?: string | null;
}

class EventFieldsDto {
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    example: 'Screen replaced',
  })
  @Clearable()
  @Transform(trim)
  @IsString()
  @MaxLength(255)
  description?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @Clearable()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'In euros',
    example: 89.9,
  })
  @Clearable()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  cost?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    minimum: 1,
    maximum: 10000,
    example: 45,
  })
  @Clearable()
  @IsInt()
  @Min(1)
  @Max(10000)
  durationMinutes?: number | null;

  @ApiPropertyOptional({
    type: [DevicePartDto],
    description: 'The parts changed; on an update, they replace the former ones',
  })
  @Optional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => DevicePartDto)
  parts?: DevicePartDto[];
}

export class CreateDeviceEventDto extends EventFieldsDto {
  static name = 'DeviceEvent.Create';

  @ApiProperty({ enum: INTERVENTION_TYPES })
  @IsIn(INTERVENTION_TYPES)
  type: string;

  @ApiProperty({
    description: 'The day it happened; not later than tomorrow, UTC',
    example: '2026-12-03',
  })
  @Matches(DAY)
  @IsDateString({ strict: true })
  occurredAt: string;

  @ApiPropertyOptional({
    enum: DEVICE_STATUSES,
    description: "The device's status after it; the change is recorded too",
  })
  @Optional()
  @IsIn(DEVICE_STATUSES)
  status?: string;
}

export class UpdateDeviceEventDto extends EventFieldsDto {
  static name = 'DeviceEvent.Update';

  @ApiPropertyOptional({ enum: INTERVENTION_TYPES })
  @Optional()
  @IsIn(INTERVENTION_TYPES)
  type?: string;

  @ApiPropertyOptional({ example: '2026-12-03' })
  @Optional()
  @Matches(DAY)
  @IsDateString({ strict: true })
  occurredAt?: string;
}

export class ChangeStatusDto {
  static name = 'TrackedDevice.Status';

  @ApiProperty({ enum: DEVICE_STATUSES })
  @IsIn(DEVICE_STATUSES)
  status: string;
}

export class TimelineQueryDto {
  @ApiPropertyOptional({ enum: EVENT_TYPES })
  @IsOptional()
  @IsIn(EVENT_TYPES)
  type?: string;

  @ApiPropertyOptional({ enum: EVENT_SOURCES })
  @IsOptional()
  @IsIn(EVENT_SOURCES)
  source?: string;

  @ApiPropertyOptional({ description: 'How many entries to skip', default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

/** The event an attachment belongs to, in a device's list. */
export class AttachmentEventDto {
  static name = 'DeviceAttachment.Event';

  @ApiProperty({ enum: EVENT_TYPES })
  type: string;

  @ApiProperty({ example: '2026-12-03' })
  occurredAt: string;

  @ApiProperty({ nullable: true, type: String })
  description: string | null;
}

/** A photo or a PDF. Its file is read at `GET tracking/attachments/:id`. */
export class DeviceAttachmentDto {
  static name = 'DeviceAttachment.Attachment';

  @ApiProperty({ example: 'a1b2c3d4-0000-4000-8000-000000000001' })
  id: string;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Its event, or null for the device itself',
  })
  eventId: string | null;

  @ApiProperty({ enum: ['photo', 'document'] })
  kind: string;

  @ApiProperty({ example: 'application/pdf' })
  mimeType: string;

  @ApiProperty({ example: 'invoice.pdf' })
  originalName: string;

  @ApiProperty({ example: 182044 })
  sizeBytes: number;

  @ApiProperty({ example: '2026-12-03T10:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ description: 'Whether the signed-in user may remove it' })
  deletable: boolean;

  @ApiPropertyOptional({
    nullable: true,
    type: AttachmentEventDto,
    description: 'In a device’s list only',
  })
  event?: AttachmentEventDto | null;
}

/** The multipart fields that come with the files. */
export class AddAttachmentsDto {
  static name = 'DeviceAttachment.Add';

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The event they belong to; the device itself without it',
  })
  @IsOptional()
  @IsUUID()
  eventId?: string;
}

export class DeviceEventDto {
  static name = 'DeviceEvent.Event';

  @ApiProperty({ example: 'c1d2e3f4-0000-4000-8000-000000000001' })
  id: string;

  @ApiProperty({ enum: EVENT_TYPES })
  type: string;

  @ApiProperty({ example: '2026-12-03' })
  occurredAt: string;

  @ApiProperty({ nullable: true, type: String })
  description: string | null;

  @ApiProperty({ nullable: true, type: String })
  notes: string | null;

  @ApiProperty({ nullable: true, type: Number, description: 'In euros' })
  cost: number | null;

  @ApiProperty({ nullable: true, type: Number })
  durationMinutes: number | null;

  @ApiProperty({
    nullable: true,
    type: Object,
    description:
      'System entries: `{from, to}` for a status change. For a transfer, `{from, to, status}`, each holder as `{kind, name}`: an organization by its name, `you` for the reader, `person` for anyone else. An entry written by a repair journey: `{issues}`, the symptoms ticked, or `{outcome, solutionTag}`.',
    example: { from: 'in_use', to: 'broken' },
  })
  data: Record<string, unknown> | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description:
      "The repair journey that wrote it, shown only to the space it belongs to: see `repair-monitor/journeys`",
  })
  journeyId: string | null;

  @ApiProperty({
    enum: EVENT_SOURCES,
    description:
      'Deduced by the server: a person reports, an organization verifies',
  })
  source: string;

  @ApiProperty({ type: [DevicePartDto] })
  parts: DevicePartDto[];

  @ApiProperty({ example: '2026-12-03T10:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ description: 'Changed after it was entered' })
  edited: boolean;

  @ApiProperty({
    description: 'Whether the signed-in user may change or delete it',
  })
  editable: boolean;

  @ApiProperty({ type: [DeviceAttachmentDto] })
  attachments: DeviceAttachmentDto[];
}

export class TimelinePageDto {
  static name = 'DeviceEvent.Timeline';

  @ApiProperty({ type: [DeviceEventDto] })
  items: DeviceEventDto[];

  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'The offset of the next entries, null at the end',
  })
  nextOffset: number | null;
}
