import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export const LANGUAGES = ['en', 'fr', 'nl', 'de'];

export class ChangePasswordDto {
  static name = 'Account.ChangePassword';

  @ApiProperty({ description: 'The password in use now' })
  @IsString()
  @IsNotEmpty()
  current: string;

  @ApiProperty({
    description: 'At least 8 characters, with a lower case, an upper case, a digit and a sign',
  })
  @IsString()
  @MaxLength(200)
  next: string;
}

export class ChangeEmailDto {
  static name = 'Account.ChangeEmail';

  @ApiProperty({ example: 'new@example.org' })
  @IsEmail()
  @MaxLength(255)
  email: string;

  @ApiProperty({ description: 'The password in use now' })
  @IsString()
  @IsNotEmpty()
  password: string;
}

export class AccountTokenDto {
  static name = 'Account.Token';

  @ApiProperty({ description: 'The token of the link emailed' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token: string;
}

export class LanguageDto {
  static name = 'Account.Language';

  @ApiProperty({ enum: LANGUAGES, description: 'The language of the emails sent to the account' })
  @IsIn(LANGUAGES)
  language: string;
}

export class LinkSentDto {
  static name = 'Account.LinkSent';

  @ApiProperty({ description: 'Whether the email left' })
  sent: boolean;
}

export class EmailChangedDto {
  static name = 'Account.EmailChanged';

  @ApiProperty({ example: 'new@example.org' })
  email: string;
}

export class AccountDeletedDto {
  static name = 'Account.Deleted';

  @ApiProperty()
  deleted: boolean;

  @ApiProperty({ description: 'For a browser still signed in to it to sign out' })
  userId: number;

  @ApiProperty({ description: 'Files whose deletion failed, logged for an administrator' })
  filesLeft: number;
}

export class ConnectedAppDto {
  static name = 'Account.ConnectedApp';

  @ApiProperty({ example: 'repair-cafe-app' })
  clientId: string;

  @ApiProperty({ example: 'openid profile email', nullable: true })
  scope: string | null;

  @ApiProperty()
  since: Date;

  @ApiProperty()
  lastUsed: Date;
}
