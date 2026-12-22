import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { In, Repository } from 'typeorm';
import { User } from 'src/users/user.entity';
import { UserService } from 'src/users/user.service';
import { Organization } from './organization.entity';
import {
  ORGANIZATION_ROLES,
  OrganizationMember,
  OrganizationRole,
} from './organization-member.entity';
import {
  InvitationStatus,
  OrganizationInvitation,
} from './organization-invitation.entity';
import { invitationEmail } from './invitation-email';
import { transferEmail } from './transfer-email';

/** A person's own devices carry it; no organization may. */
export const PERSONAL_CODE = 'SH';
/** 2 to 6 capitals or digits: `VITES` in `VITES-7K3F9Q`. */
export const ORGANIZATION_CODE = /^[A-Z0-9]{2,6}$/;
const INVITATION_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;

/** The organization a user belongs to, and as what. */
export interface Membership {
  organizationId: string;
  code: string;
  name: string;
  role: OrganizationRole;
}

export interface InvitationView {
  id: string;
  email: string;
  role: OrganizationRole;
  status: InvitationStatus | 'expired';
  expiresAt: Date;
  createdAt: Date;
}

/** The link goes back to whoever sent it: their fallback when the email does not arrive. */
export interface SentInvitation {
  invitation: InvitationView;
  emailSent: boolean;
  link: string;
}

const hashOf = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const normalEmail = (email: string) => email.trim().toLowerCase();

/** A device offered to someone (docs/device-tracking.md §6.9), as ownership-service issued it. */
export interface TransferToSend {
  token: string;
  toEmail: string;
  locale?: string;
  /** "Apple iPhone 14", or null when its model is unknown. */
  device: string | null;
  code: string;
  fromUserId: number | null;
  fromOrganizationId: string | null;
  sendEmail?: boolean;
}

/** A unique index the database refused, by name. */
export const clashOn = (error: unknown, index: string) =>
  (error as { constraint?: string }).constraint === index;

/**
 * Organizations, their members and the invitations into them
 * (docs/device-tracking.md §6.8). The Service Hub administrator creates them
 * and invites their first manager, without any access to their devices; a
 * manager then runs the team.
 */
@Injectable()
export class OrganizationsService {
  constructor(
    @InjectRepository(Organization)
    private readonly organizations: Repository<Organization>,
    @InjectRepository(OrganizationMember)
    private readonly members: Repository<OrganizationMember>,
    @InjectRepository(OrganizationInvitation)
    private readonly invitations: Repository<OrganizationInvitation>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly userService: UserService,
    private readonly config: ConfigService,
  ) {}

  async membership(userId: number): Promise<Membership | null> {
    const member = await this.members.findOne({
      where: { userId },
      relations: { organization: true },
    });
    return member ? this.membershipOf(member) : null;
  }

  /** Their names, by id: who verified what a public passport shows. */
  async names(ids: string[]): Promise<Record<string, string>> {
    if (!ids.length) return {};
    const found = await this.organizations.find({
      where: { id: In(ids) },
      select: { id: true, name: true },
    });
    return Object.fromEntries(found.map((o) => [o.id, o.name]));
  }

  /** Every organization, for the administrator. */
  async list() {
    const organizations = await this.organizations.find({
      order: { name: 'ASC' },
    });
    if (organizations.length === 0) return [];
    const ids = organizations.map((o) => o.id);
    const [members, pending] = await Promise.all([
      this.members.find({
        where: { organizationId: In(ids) },
        relations: { user: true },
      }),
      this.invitations.find({
        where: { organizationId: In(ids), status: 'pending' },
        order: { createdAt: 'DESC' },
      }),
    ]);
    return organizations.map((organization) => {
      const its = members.filter((m) => m.organizationId === organization.id);
      return {
        ...this.summaryOf(organization),
        members: its.length,
        managers: its
          .filter((m) => m.role === 'manager')
          .map((m) => m.user?.email)
          .filter((email): email is string => !!email),
        invitations: pending
          .filter((i) => i.organizationId === organization.id)
          .map((i) => this.invitationView(i)),
      };
    });
  }

  /** Creates an organization and invites its first manager. */
  async create(
    input: { name: string; code: string; managerEmail: string },
    invitedByUserId: number,
    locale?: string,
  ) {
    const name = input.name.trim();
    const code = input.code.trim().toUpperCase();
    if (!name) throw new BadRequestException('ORGANIZATION_NAME_REQUIRED');
    if (!ORGANIZATION_CODE.test(code) || code === PERSONAL_CODE) {
      throw new BadRequestException('ORGANIZATION_CODE_INVALID');
    }
    if (await this.organizations.findOne({ where: { code } })) {
      throw new ConflictException('ORGANIZATION_CODE_TAKEN');
    }
    let organization: Organization;
    try {
      organization = await this.organizations.save(
        this.organizations.create({ name, code }),
      );
    } catch (error) {
      if (clashOn(error, 'IDX_organizations_code')) {
        throw new ConflictException('ORGANIZATION_CODE_TAKEN');
      }
      throw error;
    }
    const sent = await this.send(
      organization,
      input.managerEmail,
      'manager',
      invitedByUserId,
      locale,
    );
    return { organization: this.summaryOf(organization), ...sent };
  }

  /** The code stays: the devices' codes carry it for life. */
  async rename(id: string, name: string) {
    const organization = await this.organization(id);
    organization.name = name.trim();
    if (!organization.name) {
      throw new BadRequestException('ORGANIZATION_NAME_REQUIRED');
    }
    return this.summaryOf(await this.organizations.save(organization));
  }

  /** The administrator invites a manager, when the first one never came. */
  async adminInvite(
    organizationId: string,
    email: string,
    invitedByUserId: number,
    locale?: string,
  ): Promise<SentInvitation> {
    const organization = await this.organization(organizationId);
    return this.send(organization, email, 'manager', invitedByUserId, locale);
  }

  /** Any member sees the team; only a manager changes it. */
  async memberList(organizationId: string, userId: number) {
    await this.memberOf(organizationId, userId);
    const members = await this.members.find({
      where: { organizationId },
      relations: { user: { profile: true } },
      order: { createdAt: 'ASC' },
    });
    return members.map((m) => ({
      userId: m.userId,
      email: m.user?.email ?? null,
      firstName: m.user?.profile?.firstName ?? null,
      lastName: m.user?.profile?.lastName ?? null,
      role: m.role,
      since: m.createdAt,
    }));
  }

  async changeRole(
    organizationId: string,
    userId: number,
    memberUserId: number,
    role: OrganizationRole,
  ): Promise<{ success: true }> {
    await this.manager(organizationId, userId);
    if (!ORGANIZATION_ROLES.includes(role)) {
      throw new BadRequestException(`Not a role: ${role}`);
    }
    const member = await this.member(organizationId, memberUserId);
    if (member.role !== role) {
      if (member.role === 'manager') await this.keepAManager(organizationId);
      member.role = role;
      await this.members.save(member);
    }
    return { success: true };
  }

  /** What they registered stays the organization's. */
  async removeMember(
    organizationId: string,
    userId: number,
    memberUserId: number,
  ): Promise<{ success: true }> {
    await this.manager(organizationId, userId);
    const member = await this.member(organizationId, memberUserId);
    if (member.role === 'manager') await this.keepAManager(organizationId);
    await this.members.delete(member.id);
    return { success: true };
  }

  /** A member leaves on their own; the last manager cannot. */
  async leave(userId: number): Promise<{ success: true }> {
    const member = await this.members.findOne({ where: { userId } });
    if (!member) throw new NotFoundException('MEMBER_NOT_FOUND');
    if (member.role === 'manager') await this.keepAManager(member.organizationId);
    await this.members.delete(member.id);
    return { success: true };
  }

  async invite(
    organizationId: string,
    userId: number,
    email: string,
    role: OrganizationRole,
    locale?: string,
  ): Promise<SentInvitation> {
    const { organization } = await this.manager(organizationId, userId);
    if (!ORGANIZATION_ROLES.includes(role)) {
      throw new BadRequestException(`Not a role: ${role}`);
    }
    return this.send(organization, email, role, userId, locale);
  }

  /** The invitations still waiting, expired ones included. */
  async invitationList(
    organizationId: string,
    userId: number,
  ): Promise<InvitationView[]> {
    await this.manager(organizationId, userId);
    const pending = await this.invitations.find({
      where: { organizationId, status: 'pending' },
      order: { createdAt: 'DESC' },
    });
    return pending.map((i) => this.invitationView(i));
  }

  async cancel(
    organizationId: string,
    userId: number,
    invitationId: string,
  ): Promise<{ success: true }> {
    await this.manager(organizationId, userId);
    const invitation = await this.pending(organizationId, invitationId);
    invitation.status = 'cancelled';
    invitation.resolvedAt = new Date();
    await this.invitations.save(invitation);
    return { success: true };
  }

  /**
   * A new link, valid 7 days again, emailed unless `sendEmail` is false.
   * The previous link stops working: only the token's hash is kept.
   */
  async resend(
    organizationId: string,
    userId: number,
    invitationId: string,
    locale?: string,
    sendEmail = true,
  ): Promise<SentInvitation> {
    const { organization } = await this.manager(organizationId, userId);
    const invitation = await this.pending(organizationId, invitationId);
    return this.issue(organization, invitation, locale, sendEmail);
  }

  /** What the invited person sees before answering. */
  async lookup(token: string, userId: number) {
    const invitation = await this.byToken(token);
    const [user, membership] = await Promise.all([
      this.users.findOne({ where: { id: userId } }),
      this.membership(userId),
    ]);
    return {
      organization: this.summaryOf(invitation.organization),
      role: invitation.role,
      email: invitation.email,
      status: this.statusOf(invitation),
      forThisAccount: !!user && normalEmail(user.email) === invitation.email,
      membership,
    };
  }

  async accept(token: string, userId: number): Promise<Membership> {
    const invitation = await this.usable(token, userId);
    if (await this.members.findOne({ where: { userId } })) {
      throw new ConflictException('ALREADY_IN_AN_ORGANIZATION');
    }
    try {
      await this.members.manager.transaction(async (manager) => {
        await manager.save(
          manager.create(OrganizationMember, {
            organizationId: invitation.organizationId,
            userId,
            role: invitation.role,
          }),
        );
        await manager.update(OrganizationInvitation, invitation.id, {
          status: 'accepted',
          resolvedAt: new Date(),
        });
      });
    } catch (error) {
      if (clashOn(error, 'IDX_organization_members_user')) {
        throw new ConflictException('ALREADY_IN_AN_ORGANIZATION');
      }
      throw error;
    }
    return (await this.membership(userId)) as Membership;
  }

  async decline(token: string, userId: number): Promise<{ success: true }> {
    const invitation = await this.usable(token, userId);
    invitation.status = 'declined';
    invitation.resolvedAt = new Date();
    await this.invitations.save(invitation);
    return { success: true };
  }

  /** Replaces any invitation still waiting for this address. */
  private async send(
    organization: Organization,
    rawEmail: string,
    role: OrganizationRole,
    invitedByUserId: number,
    locale?: string,
  ): Promise<SentInvitation> {
    const email = normalEmail(rawEmail);
    const user = await this.users
      .createQueryBuilder('u')
      .where('LOWER(u.email) = :email', { email })
      .getOne();
    if (
      user &&
      (await this.members.findOne({
        where: { organizationId: organization.id, userId: user.id },
      }))
    ) {
      throw new ConflictException('ALREADY_MEMBER');
    }
    await this.invitations.update(
      { organizationId: organization.id, email, status: 'pending' },
      { status: 'cancelled', resolvedAt: new Date() },
    );
    const invitation = this.invitations.create({
      organizationId: organization.id,
      email,
      role,
      invitedByUserId,
      status: 'pending',
    });
    return this.issue(organization, invitation, locale, true);
  }

  /**
   * The email offering a device, and its link, which goes back to the sender
   * when the email does not leave.
   */
  async sendTransfer(
    transfer: TransferToSend,
  ): Promise<{ emailSent: boolean; link: string }> {
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') || 'http://localhost:3010';
    // After the #: the token never reaches a server in an address.
    const link = `${frontendUrl}/app/tracking/transfer#${transfer.token}`;
    if (transfer.sendEmail === false) return { emailSent: false, link };
    const emailSent = await this.userService.sendAwaited({
      to: transfer.toEmail,
      ...transferEmail(transfer.locale, {
        from: await this.senderOf(transfer),
        device: transfer.device,
        code: transfer.code,
        url: link,
      }),
      language: transfer.locale,
    });
    return { emailSent, link };
  }

  /** An organization by its name; a person by theirs, or by their address. */
  private async senderOf(
    from: Pick<TransferToSend, 'fromUserId' | 'fromOrganizationId'>,
  ): Promise<string> {
    if (from.fromOrganizationId) {
      const organization = await this.organizations.findOne({
        where: { id: from.fromOrganizationId },
        select: { id: true, name: true },
      });
      if (organization) return organization.name;
    }
    const user = from.fromUserId
      ? await this.users.findOne({
          where: { id: from.fromUserId },
          relations: { profile: true },
        })
      : null;
    const name = [user?.profile?.firstName, user?.profile?.lastName]
      .filter(Boolean)
      .join(' ');
    return name || user?.email || 'Service Hub';
  }

  private async issue(
    organization: Organization,
    invitation: OrganizationInvitation,
    locale: string | undefined,
    sendEmail: boolean,
  ): Promise<SentInvitation> {
    const token = randomBytes(32).toString('base64url');
    invitation.tokenHash = hashOf(token);
    invitation.expiresAt = new Date(Date.now() + INVITATION_DAYS * DAY);
    const saved = await this.invitations.save(invitation);
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') || 'http://localhost:3010';
    // After the #: the token never reaches a server in an address.
    const link = `${frontendUrl}/app/tracking/invitation#${token}`;
    const emailSent = sendEmail
      ? await this.userService.sendAwaited({
          to: saved.email,
          ...invitationEmail(locale, {
            organization: organization.name,
            role: saved.role,
            url: link,
          }),
          language: locale,
        })
      : false;
    return { invitation: this.invitationView(saved), emailSent, link };
  }

  /** A pending invitation for this account's own address. */
  private async usable(
    token: string,
    userId: number,
  ): Promise<OrganizationInvitation> {
    const invitation = await this.byToken(token);
    const status = this.statusOf(invitation);
    if (status !== 'pending') {
      throw new GoneException(
        status === 'expired' ? 'INVITATION_EXPIRED' : 'INVITATION_CLOSED',
      );
    }
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user || normalEmail(user.email) !== invitation.email) {
      throw new ForbiddenException('INVITATION_FOR_ANOTHER_EMAIL');
    }
    return invitation;
  }

  private async byToken(token: string): Promise<OrganizationInvitation> {
    const invitation = token
      ? await this.invitations.findOne({
          where: { tokenHash: hashOf(token) },
          relations: { organization: true },
        })
      : null;
    if (!invitation) throw new NotFoundException('INVITATION_NOT_FOUND');
    return invitation;
  }

  private async organization(id: string): Promise<Organization> {
    const organization = await this.organizations.findOne({ where: { id } });
    if (!organization) throw new NotFoundException('Organization not found');
    return organization;
  }

  /** Someone else's organization is not found, as one that does not exist. */
  private async memberOf(
    organizationId: string,
    userId: number,
  ): Promise<OrganizationMember> {
    const member = await this.members.findOne({
      where: { organizationId, userId },
      relations: { organization: true },
    });
    if (!member) throw new NotFoundException('Organization not found');
    return member;
  }

  private async manager(
    organizationId: string,
    userId: number,
  ): Promise<OrganizationMember> {
    const member = await this.memberOf(organizationId, userId);
    if (member.role !== 'manager') {
      throw new ForbiddenException('MANAGERS_ONLY');
    }
    return member;
  }

  private async member(
    organizationId: string,
    userId: number,
  ): Promise<OrganizationMember> {
    const member = await this.members.findOne({
      where: { organizationId, userId },
    });
    if (!member) throw new NotFoundException('MEMBER_NOT_FOUND');
    return member;
  }

  private async pending(
    organizationId: string,
    invitationId: string,
  ): Promise<OrganizationInvitation> {
    const invitation = await this.invitations.findOne({
      where: { id: invitationId, organizationId, status: 'pending' },
    });
    if (!invitation) throw new NotFoundException('INVITATION_NOT_FOUND');
    return invitation;
  }

  /** An organization always keeps someone to run it. */
  private async keepAManager(organizationId: string) {
    const managers = await this.members.count({
      where: { organizationId, role: 'manager' },
    });
    if (managers <= 1) throw new ConflictException('LAST_MANAGER');
  }

  private statusOf(
    invitation: OrganizationInvitation,
  ): InvitationStatus | 'expired' {
    return invitation.status === 'pending' &&
      new Date(invitation.expiresAt).getTime() < Date.now()
      ? 'expired'
      : invitation.status;
  }

  private invitationView(invitation: OrganizationInvitation): InvitationView {
    return {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      status: this.statusOf(invitation),
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
    };
  }

  private summaryOf(organization: Organization) {
    return {
      id: organization.id,
      name: organization.name,
      code: organization.code,
      createdAt: organization.createdAt,
    };
  }

  private membershipOf(member: OrganizationMember): Membership {
    return {
      organizationId: member.organizationId,
      code: member.organization.code,
      name: member.organization.name,
      role: member.role,
    };
  }
}
