import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { DeviceModelDto } from 'src/devices/dto/device-model.dto';
import { DEVICE_STATUSES, PendingTransferDto, SPACES } from './tracked-device.dto';
import { VISUAL_CONDITIONS } from 'src/ownership/dto/personal-device.dto';
import { EVENT_TYPES } from './device-event.dto';

export const TRANSFER_STATUSES = ['pending', 'accepted', 'declined', 'cancelled'] as const;
export const DIRECTIONS = ['incoming', 'outgoing'] as const;

export class CreateTransferDto {
  static name = 'DeviceTransfer.Create';

  @ApiProperty({
    description: 'Whoever receives the device: only the account with this address can accept it',
    example: 'sam@example.org',
  })
  @IsEmail()
  @MaxLength(255)
  email: string;
}

/** The token travels in a field named `token`: the logs mask it. */
export class TransferRefDto {
  static name = 'DeviceTransfer.Ref';

  @ApiPropertyOptional({
    description: 'From the emailed link, after the #',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  token?: string;

  @ApiPropertyOptional({
    description: 'Without the link: an offer to the signed-in account’s address, from its list',
    example: 'c1d2e3f4-0000-4000-8000-000000000001',
  })
  @IsOptional()
  @IsUUID()
  id?: string;
}

export class AcceptTransferDto extends TransferRefDto {
  static name = 'DeviceTransfer.Accept';

  @ApiPropertyOptional({
    enum: SPACES,
    default: 'personal',
    description: 'Into the signed-in user’s own space, or their organization’s',
  })
  @IsOptional()
  @IsIn(SPACES)
  space?: (typeof SPACES)[number];
}

export class ResendTransferDto {
  static name = 'DeviceTransfer.Resend';

  @ApiPropertyOptional({
    default: true,
    description: 'False gives a new link to copy, without an email',
  })
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}

export class TransfersQueryDto {
  static name = 'DeviceTransfer.Query';

  @ApiProperty({
    enum: DIRECTIONS,
    description: 'Offered to the signed-in account, or by one of its spaces',
  })
  @IsIn(DIRECTIONS)
  direction: (typeof DIRECTIONS)[number];

  @ApiPropertyOptional({ enum: SPACES, default: 'personal', description: 'Outgoing only' })
  @IsOptional()
  @IsIn(SPACES)
  space?: (typeof SPACES)[number];
}

export class TransferDto extends PendingTransferDto {
  static name = 'DeviceTransfer.Transfer';

  @ApiProperty({ example: 'RC-7K3F9Q' })
  code: string;

  @ApiProperty({ type: DeviceModelDto, nullable: true })
  model: DeviceModelDto | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'The sender’s name for the device: never given to the recipient',
  })
  nickname: string | null;

  @ApiProperty({ enum: TRANSFER_STATUSES })
  status: string;

  @ApiProperty({ example: '2026-12-10T10:00:00.000Z' })
  createdAt: string;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Incoming: who offers it, an organization or a person, by name',
    example: 'Atelier Nord',
  })
  from: string | null;
}

export class SentTransferDto {
  static name = 'DeviceTransfer.Sent';

  @ApiProperty({ type: TransferDto })
  transfer: TransferDto;

  @ApiProperty({ description: 'Whether the email left: if not, copy the link' })
  emailSent: boolean;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'The link to answer, for whoever sends it to pass on',
  })
  link: string | null;
}

class PreviewEntryDto {
  @ApiProperty({ enum: EVENT_TYPES })
  type: string;

  @ApiProperty({ example: '2026-12-03' })
  occurredAt: string;

  @ApiProperty({ nullable: true, type: String })
  description: string | null;
}

class PreviewDeviceDto {
  @ApiProperty({ enum: VISUAL_CONDITIONS })
  visualCondition: string;

  @ApiProperty({ enum: DEVICE_STATUSES })
  status: string;

  @ApiProperty({ example: 3 })
  interventions: number;

  @ApiProperty({ example: 1 })
  partsReplaced: number;

  @ApiProperty({ type: [PreviewEntryDto], description: 'The 5 latest interventions' })
  latest: PreviewEntryDto[];
}

export class TransferPreviewDto {
  static name = 'DeviceTransfer.Preview';

  @ApiProperty({
    description: 'Whether the signed-in account has the address the offer was sent to',
  })
  forThisAccount: boolean;

  @ApiProperty({ type: TransferDto })
  transfer: TransferDto;

  @ApiProperty({
    type: PreviewDeviceDto,
    nullable: true,
    description: 'Only for the account invited, without costs, notes or durations',
  })
  device: PreviewDeviceDto | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'The signed-in user’s organization, which can receive it too',
  })
  organization: string | null;
}

export class AcceptedTransferDto {
  static name = 'DeviceTransfer.Accepted';

  @ApiProperty({ example: 'RC-7K3F9Q' })
  code: string;

  @ApiProperty({ enum: SPACES })
  space: (typeof SPACES)[number];
}
