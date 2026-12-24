import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import { User } from './user.entity';
import { UserService } from './user.service';
import { accountEmail } from './account-email';
import { languageOf } from './repairer-decision-email';
import { Rule, sweep } from '../retention';

const DAY_AFTER = (column: string) => `${column} < now() - interval '1 day'`;

/** The delays validated on 17/12/2026, as the privacy policy states them. */
const RULES: Record<string, Rule> = {
  // Used ones stay until they expire: a replay is told from an unknown token.
  expiredSessions: { table: 'user_refresh_tokens', where: DAY_AFTER('expires_at') },
  expiredPasswordLinks: {
    table: 'users',
    set: `"resetToken" = NULL, "resetTokenExpiresAt" = NULL`,
    where: DAY_AFTER('"resetTokenExpiresAt"'),
  },
  expiredConfirmationLinks: {
    table: 'users',
    set: `"confirmationToken" = NULL, "confirmationTokenExpiresAt" = NULL`,
    where: DAY_AFTER('"confirmationTokenExpiresAt"'),
  },
  expiredEmailChanges: {
    table: 'users',
    set: `"pendingEmail" = NULL, "emailChangeToken" = NULL, "emailChangeTokenExpiresAt" = NULL`,
    where: DAY_AFTER('"emailChangeTokenExpiresAt"'),
  },
  expiredDeletionLinks: {
    table: 'users',
    set: `"deletionToken" = NULL, "deletionTokenExpiresAt" = NULL`,
    where: DAY_AFTER('"deletionTokenExpiresAt"'),
  },
  // 30 days after the answer, or after the link ran out unanswered.
  finishedInvitations: {
    table: 'organization_invitations',
    where: `(CASE WHEN status = 'pending' THEN "expiresAt" ELSE COALESCE("resolvedAt", "expiresAt") END)
              < now() - interval '30 days'`,
  },
  rejectedOrganizationRequests: {
    table: 'organization_requests',
    where: `status = 'rejected' AND "decidedAt" < now() - interval '12 months'`,
  },
};

/** As a deletion by its owner: the last manager of others stays (LAST_MANAGER). */
const replaceable = (id: string) => `NOT EXISTS (
  SELECT 1 FROM organization_members me
   WHERE me."userId" = ${id} AND me.role = 'manager'
     AND (SELECT count(*) FROM organization_members o
           WHERE o."organizationId" = me."organizationId" AND o.role = 'manager') <= 1
     AND (SELECT count(*) FROM organization_members o
           WHERE o."organizationId" = me."organizationId") > 1)`;

/**
 * Unused for that long: since its creation if it was confirmed and never
 * used. One never confirmed goes sooner, by its own rule.
 */
const unusedFor = (delay: string, alias = '') =>
  `COALESCE(${alias}"lastActiveAt", ${alias}created_at) < now() - ${delay}
   AND (${alias}"isVerified" OR ${alias}"lastActiveAt" IS NOT NULL)`;

/** Unused for two years less 30 days: told before the deletion. */
const toWarn = (alias = '') =>
  `${unusedFor(`(interval '2 years' - interval '30 days')`, alias)} AND ${alias}"inactivityWarnedAt" IS NULL
   AND ${replaceable(`${alias || 'users.'}id`)}`;

/**
 * What user-management erases on its own each day, and the accounts due for
 * deletion, which the gateway deletes everywhere as their owner would.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly userService: UserService,
    private readonly config: ConfigService,
  ) {}

  async purge(dryRun: boolean): Promise<Record<string, number>> {
    const counts = await sweep(this.users.manager, RULES, dryRun);
    counts.inactivityWarnings = await this.warnInactive(dryRun);
    return counts;
  }

  /**
   * Never confirmed nor used after 30 days; unused for two years, told at
   * least 30 days before. An account whose warning did not leave stays, and
   * so does the last manager of an organization with other members.
   */
  dueAccounts(): Promise<{ userId: number; email: string; reason: 'unconfirmed' | 'inactive' }[]> {
    return this.users.manager.query(
      `SELECT id AS "userId", email, 'unconfirmed' AS reason FROM users
        WHERE NOT "isVerified" AND "lastActiveAt" IS NULL AND created_at < now() - interval '30 days'
          AND ${replaceable('users.id')}
       UNION ALL
       SELECT id, email, 'inactive' FROM users
        WHERE ${unusedFor(`interval '2 years'`)}
          AND "inactivityWarnedAt" < now() - interval '30 days'
          AND ${replaceable('users.id')}`,
    );
  }

  private async warnInactive(dryRun: boolean): Promise<number> {
    const m = this.users.manager;
    if (dryRun) {
      const [{ n }] = await m.query(`SELECT count(*)::int AS n FROM users WHERE ${toWarn()}`);
      return n;
    }
    const accounts: { id: number; email: string; language: string | null }[] = await m.query(
      `SELECT u.id, u.email, p.language FROM users u
         LEFT JOIN user_profiles p ON p.id = u.profile_id
        WHERE ${toWarn('u.')}`,
    );
    const frontendUrl = this.config.get<string>('FRONTEND_URL') || 'http://localhost:3010';
    let warned = 0;
    for (const account of accounts) {
      const language = languageOf(account.language);
      const sent = await this.userService.sendAwaited({
        to: account.email,
        ...accountEmail('inactivity', language, `${frontendUrl}/login`),
        language,
      });
      if (!sent) {
        // Tried again tomorrow: the deletion waits for a warning that left.
        this.logger.warn(`Inactivity warning to account ${account.id} not sent`);
        continue;
      }
      await m.query(`UPDATE users SET "inactivityWarnedAt" = now() WHERE id = $1`, [account.id]);
      warned++;
    }
    return warned;
  }
}
