import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEmail,
  IsString,
  IsOptional,
  IsEnum,
  IsObject,
  ValidateNested,
} from 'class-validator';
import { ProfileFieldsDto } from './update-profile.dto';

export class RegisterUserDto {
  static name = 'User.Register';
  @ApiProperty({
    description: 'User email address',
    example: 'newuser@example.com',
  })
  @IsEmail()
  email: string;

  @ApiProperty({
    description: 'User password',
    example: 'securepassword',
  })
  @IsString()
  password: string;

  @ApiProperty({
    description: 'Account type: customer (standard user) or repairer',
    enum: ['customer', 'repairer'],
    default: 'customer',
    required: false,
  })
  @IsOptional()
  @IsEnum(['customer', 'repairer'])
  userType?: 'customer' | 'repairer';

  @ApiProperty({
    description: 'User profile fields; any other is dropped',
    type: ProfileFieldsDto,
    required: false,
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ProfileFieldsDto)
  profile?: ProfileFieldsDto;

  @ApiProperty({
    description: 'reCAPTCHA v3 token',
    required: false,
  })
  @IsOptional()
  @IsString()
  recaptchaToken?: string;
}
