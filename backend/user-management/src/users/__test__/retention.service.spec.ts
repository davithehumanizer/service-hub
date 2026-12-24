import { Logger } from '@nestjs/common';
import { RetentionService } from '../retention.service';
import { RetentionController } from '../retention.controller';

describe('RetentionService', () => {
  let query: jest.Mock;
  let sendAwaited: jest.Mock;
  let service: RetentionService;
  const sql = () => query.mock.calls.map(([text]: [string]) => text.replace(/\s+/g, ' ').trim());

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    query = jest.fn(async (text: string) =>
      text.startsWith('SELECT u.id')
        ? [
            { id: 7, email: 'a@example.org', language: 'fr' },
            { id: 8, email: 'b@example.org', language: null },
          ]
        : text.includes('count(*)')
          ? [{ n: 2 }]
          : [],
    );
    sendAwaited = jest.fn(async () => true);
    service = new RetentionService(
      { manager: { query } } as never,
      { sendAwaited } as never,
      { get: () => 'https://hub.example' } as never,
    );
  });

  it('in a trial, counts each rule and the warnings, and sends nothing', async () => {
    const counts = await service.purge(true);
    expect(counts).toEqual({
      expiredSessions: 2,
      expiredPasswordLinks: 2,
      expiredConfirmationLinks: 2,
      expiredEmailChanges: 2,
      expiredDeletionLinks: 2,
      finishedInvitations: 2,
      rejectedOrganizationRequests: 2,
      inactivityWarnings: 2,
    });
    expect(sql().every((text) => text.startsWith('SELECT count(*)'))).toBe(true);
    expect(sendAwaited).not.toHaveBeenCalled();
  });

  it('erases each rule with the delays of the policy', async () => {
    await service.purge(false);
    const done = sql().join('\n');
    expect(done).toContain(`DELETE FROM user_refresh_tokens WHERE expires_at < now() - interval '1 day'`);
    expect(done).toContain(`"pendingEmail" = NULL, "emailChangeToken" = NULL`);
    expect(done).toContain(`DELETE FROM organization_invitations WHERE (CASE WHEN status = 'pending' THEN "expiresAt" ELSE COALESCE("resolvedAt", "expiresAt") END) < now() - interval '30 days'`);
    expect(done).toContain(`status = 'rejected' AND "decidedAt" < now() - interval '12 months'`);
  });

  it('warns an unused account in its language, and only once the mail left', async () => {
    sendAwaited.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const counts = await service.purge(false);
    expect(counts.inactivityWarnings).toBe(1);
    expect(sendAwaited.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        to: 'a@example.org',
        language: 'fr',
        subject: 'Votre compte Service Hub sera supprimé dans 30 jours',
        text: expect.stringContaining('https://hub.example/login'),
      }),
    );
    expect(sendAwaited.mock.calls[1][0]).toEqual(expect.objectContaining({ language: null }));
    const marked = query.mock.calls.filter(([text]) => text.includes('SET "inactivityWarnedAt" = now()'));
    expect(marked).toEqual([[expect.any(String), [7]]]);
    const warned = sql().find((text) => text.startsWith('SELECT u.id'));
    expect(warned).toContain(
      `COALESCE(u."lastActiveAt", u.created_at) < now() - (interval '2 years' - interval '30 days') AND (u."isVerified" OR u."lastActiveAt" IS NOT NULL) AND u."inactivityWarnedAt" IS NULL`,
    );
    expect(warned).toContain(`WHERE me."userId" = u.id AND me.role = 'manager'`);
  });

  it('names the accounts due: never used after 30 days, unused two years and warned 30 days before', async () => {
    query.mockResolvedValueOnce([{ userId: 7, email: 'a@example.org', reason: 'inactive' }]);
    await expect(service.dueAccounts()).resolves.toEqual([
      { userId: 7, email: 'a@example.org', reason: 'inactive' },
    ]);
    const [text] = sql();
    expect(text).toContain(`NOT "isVerified" AND "lastActiveAt" IS NULL AND created_at < now() - interval '30 days'`);
    // Confirmed and never used: two years after its creation.
    expect(text).toContain(`COALESCE("lastActiveAt", created_at) < now() - interval '2 years' AND ("isVerified" OR "lastActiveAt" IS NOT NULL) AND "inactivityWarnedAt" < now() - interval '30 days'`);
    // The last manager of others is never deleted on its own.
    expect(text.match(/WHERE me."userId" = users.id AND me.role = 'manager'/g)).toHaveLength(2);
  });

  it('is reached over TCP, counting only unless told otherwise', async () => {
    const controller = new RetentionController(service);
    const purge = jest.spyOn(service, 'purge').mockResolvedValue({});
    await controller.purge({});
    await controller.purge(undefined as never);
    await controller.purge({ dryRun: false });
    expect(purge.mock.calls).toEqual([[true], [true], [false]]);
    query.mockResolvedValueOnce([]);
    await expect(controller.dueAccounts()).resolves.toEqual([]);
  });
});
