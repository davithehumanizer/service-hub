import { ApiProperty } from '@nestjs/swagger';
import { VISUAL_CONDITIONS } from 'src/ownership/dto/personal-device.dto';
import { DEVICE_STATUSES } from './tracked-device.dto';
import {
  EVENT_SOURCES,
  EVENT_TYPES,
  PART_CONDITIONS,
} from './device-event.dto';

export class PassportPartDto {
  static name = 'Passport.Part';

  @ApiProperty({ example: 'Heating element' })
  name: string;

  @ApiProperty({ enum: PART_CONDITIONS, nullable: true, type: String })
  condition: string | null;
}

export class PassportStatusChangeDto {
  static name = 'Passport.StatusChange';

  @ApiProperty({ enum: DEVICE_STATUSES, nullable: true, type: String })
  from: string | null;

  @ApiProperty({ enum: DEVICE_STATUSES, nullable: true, type: String })
  to: string | null;
}

export class PassportJourneyDto {
  static name = 'Passport.Journey';

  @ApiProperty({
    type: [String],
    description: "The symptoms ticked in the repair journey, as the wizard's keys",
    example: ['no_power'],
  })
  issues: string[];

  @ApiProperty({
    nullable: true,
    type: String,
    enum: ['Fixed', 'PartiallyFixed'],
    description: 'Its answer, on the repair it wrote',
  })
  outcome: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'PartReplacement' })
  solutionTag: string | null;
}

export class PassportEntryDto {
  static name = 'Passport.Entry';

  @ApiProperty({ enum: EVENT_TYPES, example: 'repair' })
  type: string;

  @ApiProperty({ example: '2026-12-02' })
  occurredAt: string;

  @ApiProperty({
    nullable: true,
    type: String,
    example: 'Heating element replaced',
  })
  description: string | null;

  @ApiProperty({
    type: PassportStatusChangeDto,
    nullable: true,
    description: 'A status change',
  })
  status: PassportStatusChangeDto | null;

  @ApiProperty({
    type: PassportJourneyDto,
    nullable: true,
    description: 'What a repair journey of the owner said, never its free text',
  })
  journey: PassportJourneyDto | null;

  @ApiProperty({ type: [PassportPartDto] })
  parts: PassportPartDto[];

  @ApiProperty({ enum: EVENT_SOURCES })
  source: string;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'The organization that verified it',
    example: 'Atelier Nord',
  })
  verifiedBy: string | null;

  @ApiProperty({
    type: [String],
    description: 'Its photos, read at passports/:code/photos/:id',
    example: ['b7f1c0de-1f2a-4c3b-9d4e-5f6a7b8c9d0e'],
  })
  photos: string[];
}

export class PassportDto {
  static name = 'Passport.Passport';

  @ApiProperty({ example: 'SH-7K3F9Q' })
  code: string;

  @ApiProperty({ nullable: true, type: String, example: 'Samsung' })
  brand: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'Galaxy S23' })
  model: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: "In the caller's language (Accept-Language)",
    example: 'Smartphone / Pager',
  })
  category: string | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: "The catalogue's picture of the model",
  })
  image: string | null;

  @ApiProperty({ enum: DEVICE_STATUSES })
  status: string;

  @ApiProperty({ enum: VISUAL_CONDITIONS })
  visualCondition: string;

  @ApiProperty({ nullable: true, type: Number, example: 2021 })
  acquiredYear: number | null;

  @ApiProperty({ example: 2 })
  interventions: number;

  @ApiProperty({ example: 1 })
  partsReplaced: number;

  @ApiProperty({
    type: [PassportEntryDto],
    description: 'Its history, the latest first, 100 entries at most',
  })
  entries: PassportEntryDto[];
}
