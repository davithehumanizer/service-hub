import { EntityManager } from 'typeorm';

/**
 * Records that an account is used: a sign-in, a renewed session, or a call
 * of the API on its behalf. Written at most once a day; it cancels a warning
 * that the account would be deleted for not being used.
 */
export const markActive = (manager: EntityManager, userId: number) =>
  manager.query(
    `UPDATE users SET "lastActiveAt" = now(), "inactivityWarnedAt" = NULL
      WHERE id = $1 AND ("lastActiveAt" IS NULL OR "lastActiveAt" < now() - interval '1 day')`,
    [userId],
  );
