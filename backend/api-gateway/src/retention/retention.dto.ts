import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

export class RetentionRunDto {
  static name = 'Retention.Run';

  @ApiPropertyOptional({
    default: true,
    description: 'Count what would go without erasing anything. False erases.',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

export class RetentionAccountsDto {
  static name = 'Retention.Accounts';

  @ApiProperty({ description: 'Never confirmed nor used, 30 days after sign-up' })
  unconfirmed: number;

  @ApiProperty({ description: 'Unused for two years and warned at least 30 days before' })
  inactive: number;

  @ApiProperty({ description: 'Deleted in every service' })
  deleted: number;

  @ApiProperty({ description: 'Stopped at a step, logged; finished the next night' })
  failed: number;
}

export class RetentionReportDto {
  static name = 'Retention.Report';

  @ApiProperty()
  dryRun: boolean;

  @ApiProperty({
    description: 'Rows erased or emptied per service and rule; counted only in a trial',
    example: { accounts: { expiredSessions: 23 }, surveys: { linkedSurveyResponses: 13 } },
  })
  erased: Record<string, Record<string, number>>;

  @ApiProperty({ type: RetentionAccountsDto })
  accounts: RetentionAccountsDto;

  @ApiProperty({ description: 'Files of the former identification flow' })
  identificationPhotos: number;

  @ApiProperty({ type: [String], description: 'What could not be done, tried again the next night' })
  failed: string[];
}
