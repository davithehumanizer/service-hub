import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ORGANIZATION_ROLES } from '../actor';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class OrganizationDto {
  static name = 'Organization.Organization';

  @ApiProperty({ example: '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f' })
  id: string;

  @ApiProperty({ example: 'Repair Café Centre' })
  name: string;

  @ApiProperty({
    description: "Prefixes its devices' codes, for life",
    example: 'RCC',
  })
  code: string;

  @ApiProperty({ example: '2026-12-04T10:00:00.000Z' })
  createdAt: string;
}

export class MembershipDto {
  static name = 'Organization.Membership';

  @ApiProperty({ example: '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f' })
  organizationId: string;

  @ApiProperty({ example: 'RCC' })
  code: string;

  @ApiProperty({ example: 'Repair Café Centre' })
  name: string;

  @ApiProperty({ enum: ORGANIZATION_ROLES })
  role: string;
}

export class MyOrganizationDto {
  static name = 'Organization.Mine';

  @ApiProperty({
    type: MembershipDto,
    nullable: true,
    description: 'Null for someone in no organization',
  })
  membership: MembershipDto | null;
}

export class MemberDto {
  static name = 'Organization.Member';

  @ApiProperty({ example: 42 })
  userId: number;

  @ApiProperty({ nullable: true, type: String, example: 'lea@example.org' })
  email: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'Léa' })
  firstName: string | null;

  @ApiProperty({ nullable: true, type: String, example: 'Martin' })
  lastName: string | null;

  @ApiProperty({ enum: ORGANIZATION_ROLES })
  role: string;

  @ApiProperty({ example: '2026-12-04T10:00:00.000Z' })
  since: string;
}

export class InvitationDto {
  static name = 'Organization.Invitation';

  @ApiProperty({ example: 'c3d4e5f6-0a1b-4c2d-8e3f-4a5b6c7d8e9f' })
  id: string;

  @ApiProperty({ example: 'lea@example.org' })
  email: string;

  @ApiProperty({ enum: ORGANIZATION_ROLES })
  role: string;

  @ApiProperty({
    enum: ['pending', 'accepted', 'declined', 'cancelled', 'expired'],
  })
  status: string;

  @ApiProperty({ example: '2026-12-11T10:00:00.000Z' })
  expiresAt: string;

  @ApiProperty({ example: '2026-12-04T10:00:00.000Z' })
  createdAt: string;
}

export class SentInvitationDto {
  static name = 'Organization.SentInvitation';

  @ApiProperty({ type: InvitationDto })
  invitation: InvitationDto;

  @ApiProperty({
    description: 'False when the e-mail did not leave: the link is the way left',
  })
  emailSent: boolean;

  @ApiProperty({
    description:
      'The invitation link, for whoever sent it to pass on. Only the account with the invited e-mail can accept it.',
    example: 'https://example.org/app/tracking/invitation#…',
  })
  link: string;
}

export class CreatedOrganizationDto extends SentInvitationDto {
  static name = 'Organization.Created';

  @ApiProperty({ type: OrganizationDto })
  organization: OrganizationDto;
}

export class AdminOrganizationDto extends OrganizationDto {
  static name = 'Organization.Admin';

  @ApiProperty({ example: 4 })
  members: number;

  @ApiProperty({ type: [String], example: ['lea@example.org'] })
  managers: string[];

  @ApiProperty({ type: [InvitationDto], description: 'Pending, expired included' })
  invitations: InvitationDto[];
}

export class InvitationLookupDto {
  static name = 'Organization.InvitationLookup';

  @ApiProperty({ type: OrganizationDto })
  organization: OrganizationDto;

  @ApiProperty({ enum: ORGANIZATION_ROLES })
  role: string;

  @ApiProperty({ example: 'lea@example.org' })
  email: string;

  @ApiProperty({
    enum: ['pending', 'accepted', 'declined', 'cancelled', 'expired'],
  })
  status: string;

  @ApiProperty({
    description: "Whether the signed-in account's e-mail is the invited one",
  })
  forThisAccount: boolean;

  @ApiProperty({
    type: MembershipDto,
    nullable: true,
    description: 'The organization the signed-in user is already in, if any',
  })
  membership: MembershipDto | null;
}

export class SuccessDto {
  static name = 'Organization.Success';

  @ApiProperty({ example: true })
  success: true;
}

// --- Bodies ---

export class CreateOrganizationDto {
  static name = 'Organization.Create';

  @ApiProperty({ example: 'Repair Café Centre' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiProperty({
    description:
      "2 to 6 letters or digits, `SH` excepted. It prefixes the organization's device codes and never changes.",
    example: 'RCC',
  })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Matches(/^[A-Z0-9]{2,6}$/)
  code: string;

  @ApiProperty({
    description: 'Invited as its first manager',
    example: 'lea@example.org',
  })
  @Transform(trim)
  @IsEmail()
  @MaxLength(255)
  managerEmail: string;
}

export class RenameOrganizationDto {
  static name = 'Organization.Rename';

  @ApiProperty({ example: 'Repair Café du Centre' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;
}

export class InviteManagerDto {
  static name = 'Organization.InviteManager';

  @ApiProperty({ example: 'lea@example.org' })
  @Transform(trim)
  @IsEmail()
  @MaxLength(255)
  email: string;
}

export class InviteMemberDto extends InviteManagerDto {
  static name = 'Organization.InviteMember';

  @ApiProperty({ enum: ORGANIZATION_ROLES })
  @IsIn(ORGANIZATION_ROLES)
  role: string;
}

export class ChangeRoleDto {
  static name = 'Organization.ChangeRole';

  @ApiProperty({ enum: ORGANIZATION_ROLES })
  @IsIn(ORGANIZATION_ROLES)
  role: string;
}

export class ResendInvitationDto {
  static name = 'Organization.ResendInvitation';

  @ApiPropertyOptional({
    description:
      'False gives a new link without e-mailing it, to copy. Either way the former link stops working.',
    default: true,
  })
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}

export class InvitationTokenDto {
  static name = 'Organization.InvitationToken';

  @ApiProperty({
    description:
      "The part after `#` in the invitation link: sent in the body, never in an address, so it stays out of the servers' logs",
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  token: string;
}
