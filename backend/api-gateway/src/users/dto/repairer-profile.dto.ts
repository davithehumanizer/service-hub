import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * What a repairer may set on their own profile. Anything not listed here, an
 * `id` or a `user` above all, is stripped by the global ValidationPipe.
 */
export class CreateRepairerProfileDto {
  static name = 'User.RepairerProfile.Create';

  @ApiProperty({ example: 'Atelier du Canal' })
  @IsString()
  @MaxLength(255)
  businessName: string;

  @ApiPropertyOptional({ enum: ['individual', 'professional'] })
  @IsOptional()
  @IsIn(['individual', 'professional'])
  repairerType?: 'individual' | 'professional';

  @ApiPropertyOptional({ example: 'BE0123456789' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  vatNumber?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @ApiPropertyOptional({ example: 'Rue de la Loi 16' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  address?: string | null;

  @ApiPropertyOptional({ example: 'Brussels' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  city?: string | null;

  @ApiPropertyOptional({ example: 'Belgium' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  country?: string | null;

  @ApiPropertyOptional({ example: '1000' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string | null;

  @ApiPropertyOptional({ example: '+32 470 00 00 00' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @ApiPropertyOptional({ example: 'https://atelier.example' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  website?: string | null;

  @ApiPropertyOptional({ type: [String], example: ['Smartphones'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  deviceSpecialties?: string[] | null;
}

export class UpdateRepairerProfileDto extends PartialType(
  CreateRepairerProfileDto,
) {
  static name = 'User.RepairerProfile.Update';
}
