import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { ChangeRepairerProposalDto } from './propose-repairer.dto';

export class StartRepairerClaimDto {
  static name = 'RepairerClaim.Start';

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  repairerId: string;

  @ApiPropertyOptional({ enum: ['en', 'fr', 'nl', 'de'], description: 'Of the email; English otherwise' })
  @IsOptional()
  @IsIn(['en', 'fr', 'nl', 'de'])
  language?: string;
}

export class RepairerClaimSentDto {
  static name = 'RepairerClaim.Sent';

  @ApiProperty()
  sent: boolean;
}

export class RepairerClaimTokenDto {
  static name = 'RepairerClaim.Token';

  @ApiProperty({ description: 'From the link in the email, after #' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  token: string;
}

export class CorrectRepairerClaimDto extends RepairerClaimTokenDto {
  static name = 'RepairerClaim.Correct';

  @ApiProperty({ type: ChangeRepairerProposalDto })
  @ValidateNested()
  @Type(() => ChangeRepairerProposalDto)
  changes: ChangeRepairerProposalDto;
}

export class RepairerClaimCorrectedDto {
  static name = 'RepairerClaim.Corrected';

  @ApiProperty({ description: 'False when nothing differed from the page' })
  changed: boolean;
}

export class RepairerClaimRemovedDto {
  static name = 'RepairerClaim.Removed';

  @ApiProperty()
  removed: boolean;
}

export class DeleteRepairerDto {
  static name = 'Repairer.Delete';

  @ApiPropertyOptional({
    description: 'Removed on the request of whoever holds it: kept out of every import and proposal',
  })
  @IsOptional()
  @IsBoolean()
  exclude?: boolean;
}
