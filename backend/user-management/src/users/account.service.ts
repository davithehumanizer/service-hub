import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { MoreThan, Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { User } from './user.entity';
import { UserService, expiresIn, hashOf, newToken } from './user.service';
import { RefreshTokenService } from '../auth/refresh-token.service';
import { AccountEmail, accountEmail } from './account-email';
import { languageOf } from './repairer-decision-email';
import { markActive } from './activity';

/** How long the links to change an address or delete an account work. */
const LINK_TTL = 60 * 60 * 1000;

/** At least 8 characters, with a lower case, an upper case, a digit and a sign. */
export const isStrongPassword = (password: string) =>
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).{8,}$/.test(password ?? '');

/** What a signed-in user does to their own account. */
@Injectable()
export class AccountService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly userService: UserService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly config: ConfigService,
  ) {}

  /** Every session ends, this one included: the password may have leaked. */
  async changePassword(
    userId: number,
    current: string,
    next: string,
  ): Promise<void> {
    await this.checkPassword(userId, current);
    if (!isStrongPassword(next)) throw new BadRequestException('PASSWORD_TOO_WEAK');
    await this.users.update(userId, {
      password: await bcrypt.hash(next, 10),
      sessionsEndedAt: new Date(),
    });
    await this.refreshTokens.revokeAllForUser(userId);
  }

  /** The new address changes nothing until its owner follows the link. */
  async requestEmailChange(
    userId: number,
    email: string,
    password: string,
    locale?: string,
  ): Promise<{ sent: boolean }> {
    await this.checkPassword(userId, password);
    const address = (email ?? '').trim();
    if (await this.taken(address)) throw new ConflictException('EMAIL_TAKEN');
    const token = newToken();
    await this.users.update(userId, {
      pendingEmail: address,
      emailChangeToken: hashOf(token),
      emailChangeTokenExpiresAt: expiresIn(LINK_TTL),
    });
    const language = await this.languageOf(userId, locale);
    return {
      sent: await this.mail(address, 'emailChange', language, `confirm-email#${token}`),
    };
  }

  /**
   * The previous address is told, in case someone else asked. What was sent
   * to it here follows; it is kept until the gateway has moved what the other
   * services hold.
   */
  async confirmEmailChange(token: string): Promise<{ email: string; userId: number }> {
    const user = token
      ? await this.users.findOne({
          where: {
            emailChangeToken: hashOf(token),
            emailChangeTokenExpiresAt: MoreThan(new Date()),
          },
          select: { id: true, email: true, pendingEmail: true },
          loadEagerRelations: false,
        })
      : null;
    if (!user?.pendingEmail) throw new BadRequestException('INVALID_OR_EXPIRED_TOKEN');
    if (await this.taken(user.pendingEmail)) throw new ConflictException('EMAIL_TAKEN');
    await this.users.update(user.id, {
      email: user.pendingEmail,
      formerEmails: () => 'array_append("formerEmails", email::text)',
      pendingEmail: null,
      emailChangeToken: null,
      emailChangeTokenExpiresAt: null,
      // The links sent to the previous mailbox work no more.
      deletionToken: null,
      deletionTokenExpiresAt: null,
      resetToken: null,
      resetTokenExpiresAt: null,
      // The link reached the new mailbox.
      isVerified: true,
    });
    await this.users.manager.query(
      `UPDATE organization_invitations SET email = $2 WHERE lower(email) = lower($1)`,
      [user.email, user.pendingEmail],
    );
    await this.mail(user.email, 'emailChanged', await this.languageOf(user.id));
    return { email: user.pendingEmail, userId: user.id };
  }

  /** One account's former addresses still to be moved, or everyone's. */
  formerEmails(
    userId?: number,
  ): Promise<{ userId: number; email: string; former: string[] }[]> {
    return this.users.manager.query(
      `SELECT id AS "userId", email, "formerEmails" AS former FROM users
        WHERE "formerEmails" IS NOT NULL AND ($1::int IS NULL OR id = $1)`,
      [userId ?? null],
    );
  }

  /** Moved everywhere: those only, one may have been added meanwhile. */
  async formerEmailsCarried(userId: number, former: string[]): Promise<void> {
    await this.users.manager.query(
      `UPDATE users
          SET "formerEmails" = NULLIF(ARRAY(SELECT e FROM unnest("formerEmails") e
                                             WHERE e <> ALL($2::text[])), '{}'::text[])
        WHERE id = $1`,
      [userId, former],
    );
  }

  /** Nothing is deleted until the link emailed is followed. */
  async requestDeletion(
    userId: number,
    locale?: string,
  ): Promise<{ sent: boolean }> {
    const user = await this.userService.findById(userId);
    if (!user) throw new NotFoundException('USER_NOT_FOUND');
    await this.checkSuccession(userId);
    const token = newToken();
    await this.users.update(userId, {
      deletionToken: hashOf(token),
      deletionTokenExpiresAt: expiresIn(LINK_TTL),
    });
    const language = languageOf(user.profile?.language) ?? languageOf(locale);
    return {
      sent: await this.mail(user.email, 'deletion', language, `delete-account#${token}`),
    };
  }

  /** The account a deletion link is for, while the link works. */
  async deletionTarget(token: string): Promise<{ userId: number; email: string }> {
    const user = token
      ? await this.users.findOne({
          where: {
            deletionToken: hashOf(token),
            deletionTokenExpiresAt: MoreThan(new Date()),
          },
          select: { id: true, email: true },
          loadEagerRelations: false,
        })
      : null;
    if (!user) throw new BadRequestException('INVALID_OR_EXPIRED_TOKEN');
    // Checked again: a manager may have left since the link was sent.
    await this.checkSuccession(user.id);
    return { userId: user.id, email: user.email };
  }

  /** First step of a deletion: no session can be renewed or used meanwhile. */
  async endSessions(userId: number): Promise<void> {
    await this.users.update(userId, { sessionsEndedAt: new Date() });
    await this.refreshTokens.revokeAllForUser(userId);
  }

  /**
   * For the gateway: whether the account exists, and the second before which
   * its tokens are refused.
   */
  async sessions(userId: number): Promise<{ exists: boolean; validAfter: number | null }> {
    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, sessionsEndedAt: true },
      loadEagerRelations: false,
    });
    if (!user) return { exists: false, validAfter: null };
    // Asked for every token in use, the site's or an application's.
    await markActive(this.users.manager, userId);
    const ended = user.sessionsEndedAt ? new Date(user.sessionsEndedAt).getTime() : null;
    return { exists: true, validAfter: ended === null ? null : Math.floor(ended / 1000) };
  }

  /**
   * Last step of a deletion, once the other services have forgotten the
   * account. Memberships, organization requests and the repairer profile go
   * by cascade; the profile does not, its key being on the users side.
   */
  async forget(userId: number): Promise<void> {
    await this.users.manager.transaction(async (m) => {
      const [user] = await m.query(
        `SELECT email, profile_id FROM users WHERE id = $1`,
        [userId],
      );
      if (!user) return;
      await m.query(`DELETE FROM user_refresh_tokens WHERE user_id = $1`, [userId]);
      await m.query(
        `DELETE FROM organization_invitations WHERE lower(email) = lower($1)`,
        [user.email],
      );
      await m.query(
        `UPDATE organization_invitations SET "invitedByUserId" = NULL WHERE "invitedByUserId" = $1`,
        [userId],
      );
      await m.query(
        `UPDATE organization_requests SET "decidedByUserId" = NULL WHERE "decidedByUserId" = $1`,
        [userId],
      );
      await m.query(`DELETE FROM users WHERE id = $1`, [userId]);
      if (user.profile_id) {
        await m.query(`DELETE FROM user_profiles WHERE id = $1`, [user.profile_id]);
      }
    });
  }

  /** What this service holds about the account, for its owner. */
  async export(userId: number): Promise<Record<string, unknown>> {
    const user = await this.users.findOne({
      where: { id: userId },
      relations: ['profile', 'repairerProfile'],
    });
    if (!user) throw new NotFoundException('USER_NOT_FOUND');
    const m = this.users.manager;
    const [activity] = await m.query(
      `SELECT "lastActiveAt", "inactivityWarnedAt" FROM users WHERE id = $1`,
      [userId],
    );
    const organization = await m.query(
      `SELECT o.name, o.code, mb.role, mb."createdAt" AS since
         FROM organization_members mb JOIN organizations o ON o.id = mb."organizationId"
        WHERE mb."userId" = $1`,
      [userId],
    );
    const invitations = await m.query(
      `SELECT o.name AS organization, i.role, i.status, i."createdAt", i."expiresAt"
         FROM organization_invitations i JOIN organizations o ON o.id = i."organizationId"
        WHERE lower(i.email) = lower($1)`,
      [user.email],
    );
    const organizationRequests = await m.query(
      `SELECT name, type, city, website, "vatNumber", message, status, reason, "createdAt", "decidedAt"
         FROM organization_requests WHERE "userId" = $1`,
      [userId],
    );
    const { profile, repairerProfile } = user;
    return {
      account: {
        email: user.email,
        role: user.role?.name ?? null,
        verified: user.isVerified,
        createdAt: user.created_at,
        lastActiveAt: activity?.lastActiveAt ?? null,
        inactivityWarnedAt: activity?.inactivityWarnedAt ?? null,
      },
      profile: profile
        ? {
            firstName: profile.firstName,
            lastName: profile.lastName,
            phone: profile.phone,
            address: profile.address,
            city: profile.city,
            country: profile.country,
            language: profile.language,
          }
        : null,
      repairerProfile: repairerProfile
        ? { ...repairerProfile, id: undefined, user: undefined }
        : null,
      organization: organization[0] ?? null,
      invitations,
      organizationRequests,
    };
  }

  /**
   * The last manager of an organization with other members names another
   * first, as to leave it: nobody could manage it afterwards.
   */
  private async checkSuccession(userId: number): Promise<void> {
    const [member] = await this.users.manager.query(
      `SELECT "organizationId", role FROM organization_members WHERE "userId" = $1`,
      [userId],
    );
    if (member?.role !== 'manager') return;
    const [{ managers, members }] = await this.users.manager.query(
      `SELECT count(*) FILTER (WHERE role = 'manager')::int AS managers, count(*)::int AS members
         FROM organization_members WHERE "organizationId" = $1`,
      [member.organizationId],
    );
    if (managers <= 1 && members > 1) throw new ConflictException('LAST_MANAGER');
  }

  private async checkPassword(userId: number, password: string): Promise<void> {
    const hash = await this.userService.passwordHashOf(userId);
    if (!password || !(await bcrypt.compare(password, hash))) {
      throw new BadRequestException('WRONG_PASSWORD');
    }
  }

  /** Addresses differ by case only in how people type them. */
  private async taken(email: string): Promise<boolean> {
    if (!email) throw new BadRequestException('EMAIL_REQUIRED');
    const count = await this.users
      .createQueryBuilder('u')
      .where('lower(u.email) = lower(:email)', { email })
      .getCount();
    return count > 0;
  }

  private async languageOf(userId: number, locale?: string) {
    const user = await this.userService.findById(userId);
    return languageOf(user?.profile?.language) ?? languageOf(locale);
  }

  private mail(
    to: string,
    kind: AccountEmail,
    language: string | null,
    path?: string,
  ): Promise<boolean> {
    const frontendUrl =
      this.config.get<string>('FRONTEND_URL') || 'http://localhost:3010';
    const mail = accountEmail(kind, language, path && `${frontendUrl}/${path}`);
    return this.userService.sendAwaited({ to, ...mail, language });
  }
}
