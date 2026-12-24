import { ApiProperty } from '@nestjs/swagger';
import { IsObject } from 'class-validator';

export class SubmitSurveyResponseDto {
  static name = 'Survey.SubmitResponse';

  @ApiProperty({
    description: 'The answers, by question id',
    type: 'object',
    additionalProperties: true,
    example: { q1: 5 },
  })
  @IsObject()
  answers: Record<string, unknown>;
}
