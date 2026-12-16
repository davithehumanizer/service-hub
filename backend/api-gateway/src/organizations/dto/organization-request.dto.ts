import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { OrganizationDto } from './organization.dto';

export const ORGANIZATION_TYPES = [
  'repair_workshop',
  'refurbisher',
  'reuse_shop',
  'other',
] as const;

export const CODE_STATUSES = ['available', 'invalid', 'taken', 'requested'] as const;

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

const CODE_RULE =
  "2 to 6 letters or digits, `SH` excepted. It prefixes the organization's device codes and never changes.";

// --- Answers ---

export class OrganizationRequestDto {
  static name = 'OrganizationRequest.Request';

  @ApiProperty({ example: '6a1f0c2e-3b4d-4e5f-8a9b-0c1d2e3f4a5b' })
  id: string;

  @ApiProperty({ example: 'Repair Café Centre' })
  name: string;

  @ApiProperty({ example: 'RCC' })
  code: string;

  @ApiProperty({ enum: ORGANIZATION_TYPES })
  type: string;

  @ApiProperty({ example: 'Lille' })
  city: string;

  @ApiProperty({ nullable: true, type: String, example: 'https://repaircafe.example' })
  website: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'FR12345678901' })
  vatNumber: string | null;

  @ApiProperty({ nullable: true, type: String })
  message: string | null;

  @ApiProperty({ enum: ['pending', 'approved', 'rejected'] })
  status: string;

  @ApiProperty({ nullable: true, type: String, description: 'Why it was refused' })
  reason: string | null;

  @ApiProperty({ example: '2026-12-16T10:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ nullable: true, type: String })
  decidedAt: string | null;
}

export class OrganizationRequestPrefillDto {
  static name = 'OrganizationRequest.Prefill';

  @ApiProperty({ example: 'Fix It' })
  name: string;

  @ApiProperty({ example: 'Gent' })
  city: string;

  @ApiProperty({ nullable: true, type: String })
  website: string | null;

  @ApiProperty({ nullable: true, type: String })
  vatNumber: string | null;

  @ApiProperty({ enum: ORGANIZATION_TYPES })
  type: string;
}

export class MyOrganizationRequestDto {
  static name = 'OrganizationRequest.Mine';

  @ApiProperty({
    type: OrganizationRequestDto,
    nullable: true,
    description: 'The pending request, or the last one refused',
  })
  request: OrganizationRequestDto | null;

  @ApiProperty({
    type: OrganizationRequestPrefillDto,
    nullable: true,
    description: "From the signed-in user's repairer profile, if any",
  })
  prefill: OrganizationRequestPrefillDto | null;
}

export class CodeAvailabilityDto {
  static name = 'OrganizationRequest.CodeAvailability';

  @ApiProperty({ example: 'RCC' })
  code: string;

  @ApiProperty({
    enum: CODE_STATUSES,
    description: '`requested`: another request waits for it.',
  })
  status: string;
}

export class RequesterDto {
  static name = 'OrganizationRequest.Requester';

  @ApiProperty({ example: 42 })
  userId: number;

  @ApiProperty({ nullable: true, type: String, example: 'lea@example.org' })
  email: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'Léa Martin' })
  name: string | null;
}

export class PendingOrganizationRequestDto extends OrganizationRequestDto {
  static name = 'OrganizationRequest.Pending';

  @ApiProperty({ type: RequesterDto })
  requester: RequesterDto;
}

export class ApprovedOrganizationRequestDto {
  static name = 'OrganizationRequest.Approved';

  @ApiProperty({ type: OrganizationRequestDto })
  request: OrganizationRequestDto;

  @ApiProperty({ type: OrganizationDto })
  organization: OrganizationDto;

  @ApiProperty({ description: 'Whether the e-mail to its author left' })
  emailSent: boolean;
}

export class RejectedOrganizationRequestDto {
  static name = 'OrganizationRequest.Rejected';

  @ApiProperty({ type: OrganizationRequestDto })
  request: OrganizationRequestDto;

  @ApiProperty({ description: 'Whether the e-mail to its author left' })
  emailSent: boolean;
}

// --- Bodies and queries ---

export class SubmitOrganizationRequestDto {
  static name = 'OrganizationRequest.Submit';

  @ApiProperty({ example: 'Repair Café Centre' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiProperty({ description: CODE_RULE, example: 'RCC' })
  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z0-9]{2,6}$/)
  code: string;

  @ApiProperty({ enum: ORGANIZATION_TYPES })
  @IsIn(ORGANIZATION_TYPES)
  type: string;

  @ApiProperty({ example: 'Lille' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  city: string;

  @ApiPropertyOptional({ example: 'https://repaircafe.example' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(255)
  website?: string;

  @ApiPropertyOptional({ example: 'FR12345678901' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(50)
  vatNumber?: string;

  @ApiPropertyOptional({ description: 'For the administrator', maxLength: 1000 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;
}

export class CodeAvailabilityQueryDto {
  static name = 'OrganizationRequest.CodeQuery';

  @ApiProperty({ example: 'RCC' })
  @Transform(upper)
  @IsString()
  @MaxLength(20)
  code: string;
}

export class ApproveOrganizationRequestDto {
  static name = 'OrganizationRequest.Approve';

  @ApiPropertyOptional({ description: 'The name, corrected', example: 'Repair Café du Centre' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ description: `The code, corrected. ${CODE_RULE}`, example: 'RCDC' })
  @Transform(upper)
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9]{2,6}$/)
  code?: string;
}

export class RejectOrganizationRequestDto {
  static name = 'OrganizationRequest.Reject';

  @ApiPropertyOptional({ description: 'Sent to its author', maxLength: 1000 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
