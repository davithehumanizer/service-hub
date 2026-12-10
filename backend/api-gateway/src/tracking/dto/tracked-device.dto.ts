import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  DeviceModelDto,
  DeviceModelVariantDto,
} from 'src/devices/dto/device-model.dto';
import {
  USAGE_INTENSITIES,
  VISUAL_CONDITIONS,
} from 'src/ownership/dto/personal-device.dto';
import { MAX_ID } from 'src/common/database-id';

// Absent, or a value: @IsOptional() would let null through as well, and
// store 1970-01-01 for a date or erase a model.
const Optional = () => ValidateIf((_, value) => value !== undefined);

export const DEVICE_STATUSES = [
  'received',
  'in_use',
  'broken',
  'in_repair',
  'ready_for_sale',
  'left',
  'recycled',
] as const;

export const PAGE_SIZES = [10, 25, 50] as const;

/** The user's own devices, or their organization's. */
export const SPACES = ['personal', 'organization'] as const;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class TypedDeviceDto {
  static name = 'TrackedDevice.Typed';

  @ApiProperty({ example: 'Fairphone' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  brand: string;

  @ApiProperty({ example: 'Fairphone 5' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({ example: 12 })
  @Optional()
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  categoryId?: number;
}

export class RegisterTrackedDeviceDto {
  static name = 'TrackedDevice.Register';

  @ApiPropertyOptional({
    type: TypedDeviceDto,
    description:
      'A device typed in by hand, sent without a model or variant: added to the catalogue, or found there under its name.',
  })
  @Optional()
  @ValidateNested()
  @Type(() => TypedDeviceDto)
  typed?: TypedDeviceDto;

  @ApiPropertyOptional({
    description: 'The device model. Taken from the variant when omitted.',
    example: 877165,
  })
  @Optional()
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  modelId?: number;

  @ApiPropertyOptional({
    description: 'The variant, when known: it must be one of the model.',
    example: 724390,
  })
  @Optional()
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  deviceId?: number;

  @ApiPropertyOptional({ example: "Léa's phone" })
  @Optional()
  @IsString()
  @MaxLength(100)
  nickname?: string;

  @ApiPropertyOptional({ example: 'F17ZK4XYN72J' })
  @Optional()
  @IsString()
  @MaxLength(100)
  serialNumber?: string;

  @ApiPropertyOptional({ enum: VISUAL_CONDITIONS, example: 'good' })
  @Optional()
  @IsIn(VISUAL_CONDITIONS)
  visualCondition?: string;

  @ApiPropertyOptional({ enum: USAGE_INTENSITIES, example: 'moderate' })
  @Optional()
  @IsIn(USAGE_INTENSITIES)
  usageIntensity?: string;

  @ApiPropertyOptional({
    description: 'When it was bought, to the month: unknown when omitted',
    example: '2023-06-01',
  })
  @Optional()
  @IsDateString()
  acquiredAt?: string;

  @ApiPropertyOptional({
    enum: SPACES,
    default: 'personal',
    description: "The organization's space needs its member",
  })
  @Optional()
  @IsIn(SPACES)
  space?: (typeof SPACES)[number];
}

export class UpdateTrackedDeviceDto {
  static name = 'TrackedDevice.Update';

  @ApiPropertyOptional({
    description:
      'Another model: the variant goes unless one of the new model is given',
  })
  @Optional()
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  modelId?: number;

  @ApiPropertyOptional({
    description: 'The variant, or null to forget it',
    nullable: true,
    type: Number,
  })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(MAX_ID)
  deviceId?: number | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(100)
  nickname?: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @MaxLength(100)
  serialNumber?: string | null;

  @ApiPropertyOptional({ enum: VISUAL_CONDITIONS })
  @Optional()
  @IsIn(VISUAL_CONDITIONS)
  visualCondition?: string;

  @ApiPropertyOptional({ enum: USAGE_INTENSITIES })
  @Optional()
  @IsIn(USAGE_INTENSITIES)
  usageIntensity?: string;

  @ApiPropertyOptional({ example: '2023-06-01', nullable: true, type: String })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsDateString()
  acquiredAt?: string | null;

  @ApiPropertyOptional({
    description:
      'Whether anyone can read its passport, without an account, at /p/<code>',
  })
  @Optional()
  @IsBoolean()
  passportPublic?: boolean;
}

export class TrackedDevicesQueryDto {
  static name = 'TrackedDevice.Query';

  @ApiPropertyOptional({ enum: SPACES, default: 'personal' })
  @IsOptional()
  @IsIn(SPACES)
  space?: (typeof SPACES)[number];

  @ApiPropertyOptional({
    description:
      'Part of a code, a brand, a model, a name or a serial number. A whole code, typed any way, is returned in `exactCode`.',
    example: 'iphone',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    description: 'One of the `brands` a previous page returned',
    example: 'Apple',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  brand?: string;

  @ApiPropertyOptional({ enum: DEVICE_STATUSES })
  @IsOptional()
  @IsIn(DEVICE_STATUSES)
  status?: string;

  @ApiPropertyOptional({
    description:
      'true: not left nor recycled; false: left or recycled; absent: both',
    type: Boolean,
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === 'true' || value === true
      ? true
      : value === 'false' || value === false
        ? false
        : value,
  )
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Transform(({ value }) => (value ? parseInt(String(value), 10) : undefined))
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ enum: PAGE_SIZES, default: 25 })
  @IsOptional()
  @Transform(({ value }) => (value ? parseInt(String(value), 10) : undefined))
  @IsIn(PAGE_SIZES)
  limit?: number = 25;
}

export class TrackedDeviceIndicatorsDto {
  static name = 'TrackedDevice.Indicators';

  @ApiProperty({
    description: 'Interventions, system entries aside',
    example: 3,
  })
  interventions: number;

  @ApiProperty({
    nullable: true,
    description: 'The latest intervention',
    example: {
      type: 'repair',
      occurredAt: '2026-11-20',
      description: 'Screen replaced',
    },
  })
  lastIntervention: {
    type: string;
    occurredAt: string;
    description: string | null;
  } | null;

  @ApiProperty({ example: 2 })
  partsReplaced: number;

  @ApiProperty({
    description:
      "Minutes the signed-in user entered; another space's never count",
    example: 75,
  })
  minutesSpent: number;

  @ApiProperty({
    description: 'In euros, what the signed-in user entered',
    example: 89.9,
  })
  totalCost: number;
}

/** A device's offer still pending, on its page. */
export class PendingTransferDto {
  static name = 'DeviceTransfer.Pending';

  @ApiProperty({ example: 'c1d2e3f4-0000-4000-8000-000000000001' })
  id: string;

  @ApiProperty({ example: 'sam@example.org' })
  toEmail: string;

  @ApiProperty({ example: '2026-12-24T10:00:00.000Z' })
  expiresAt: string;

  @ApiProperty({ description: 'Past its 14 days: renew or cancel it' })
  expired: boolean;
}

export class TrackedDeviceDto {
  static name = 'TrackedDevice.Device';

  @ApiProperty({ example: 'b7f1c0de-1f2a-4c3b-9d4e-5f6a7b8c9d0e' })
  id: string;

  @ApiProperty({
    description: 'Fixed for life, whoever holds the device later',
    example: 'SH-7K3F9Q',
  })
  code: string;

  @ApiProperty({
    enum: SPACES,
    description: "Whose it is: the user's own, or their organization's",
  })
  space: (typeof SPACES)[number];

  @ApiProperty({ example: 877165 })
  modelId: number;

  @ApiProperty({ nullable: true, type: Number, example: 724390 })
  deviceId: number | null;

  @ApiProperty({ nullable: true, type: String, example: "Léa's phone" })
  nickname: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'F17ZK4XYN72J' })
  serialNumber: string | null;

  @ApiProperty({ enum: DEVICE_STATUSES })
  status: string;

  @ApiProperty({ example: '2026-12-03T10:00:00.000Z' })
  statusChangedAt: string;

  @ApiProperty({ enum: VISUAL_CONDITIONS })
  visualCondition: string;

  @ApiProperty({ enum: USAGE_INTENSITIES })
  usageIntensity: string;

  @ApiProperty({ example: '2023-06-01T00:00:00.000Z', nullable: true, type: String })
  acquiredAt: string | null;

  @ApiProperty({
    description: 'When it was registered in the Service Hub',
    example: '2026-12-03T10:00:00.000Z',
  })
  createdAt: string;

  @ApiProperty({
    description:
      'Whether anyone can read its passport, without an account, at /p/<code>',
    example: false,
  })
  passportPublic: boolean;

  @ApiProperty({
    type: DeviceModelDto,
    nullable: true,
    description: 'The model, null if it no longer exists',
  })
  model: DeviceModelDto | null;

  @ApiProperty({
    type: DeviceModelVariantDto,
    nullable: true,
    description: 'The variant, null when not known or no longer existing',
  })
  variant: DeviceModelVariantDto | null;

  @ApiPropertyOptional({
    type: TrackedDeviceIndicatorsDto,
    description: "The overview's figures, on the device's own page only",
  })
  indicators?: TrackedDeviceIndicatorsDto;

  @ApiPropertyOptional({
    type: PendingTransferDto,
    nullable: true,
    description: "On the device's own page: its offer to someone, still pending",
  })
  transfer?: PendingTransferDto | null;

  @ApiPropertyOptional({
    description: 'In the list: interventions so far',
    example: 3,
  })
  interventions?: number;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'In the list: the day of the latest intervention',
    example: '2026-11-20',
  })
  lastInterventionAt?: string | null;
}

export class TrackedDevicePageDto {
  static name = 'TrackedDevice.Page';

  @ApiProperty({ type: [TrackedDeviceDto] })
  items: TrackedDeviceDto[];

  @ApiProperty({ example: 42 })
  total: number;

  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ enum: PAGE_SIZES })
  limit: number;

  @ApiProperty({
    description: 'The brands of all the devices of the space, for the filter',
    type: [String],
    example: ['Apple', 'Samsung'],
  })
  brands: string[];

  @ApiProperty({
    description: 'The device whose code `q` is, if any: open it directly',
    nullable: true,
    type: String,
    example: null,
  })
  exactCode: string | null;
}
