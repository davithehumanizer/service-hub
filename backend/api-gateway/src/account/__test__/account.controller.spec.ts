import { ForbiddenException, Logger, UnauthorizedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { of, throwError } from 'rxjs';
import { AccountController, ownAccount } from '../account.controller';
import { DeletedFilesService } from 'src/ownership/deleted-files.service';
import { AccountDeletionService } from '../account-deletion.service';
import { FormerEmailsService } from '../former-emails.service';
import { ChangeEmailDto, LanguageDto } from '../dto/account.dto';

const service = (answers: Record<string, unknown> = {}) => ({
  send: jest.fn(({ cmd }: { cmd: string }, _payload?: unknown) =>
    of(answers[cmd] ?? { success: true }),
  ),
});

describe('AccountController', () => {
  let users: ReturnType<typeof service>;
  let auth: ReturnType<typeof service>;
  let ownership: ReturnType<typeof service>;
  let journeys: ReturnType<typeof service>;
  let devices: ReturnType<typeof service>;
  let repairers: ReturnType<typeof service>;
  let apiCatalog: ReturnType<typeof service>;
  let notifications: ReturnType<typeof service>;
  let storage: { getFile: jest.Mock; deleteFile: jest.Mock };
  let sessions: { forget: jest.Mock };
  let journal: { record: jest.Mock };
  let controller: AccountController;
  const me = { user: { id: 7 } };

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    users = service({
      account_export: { account: { email: 'me@example.org' }, profile: null },
      account_deletion_target: { userId: 7, email: 'me@example.org' },
      find_user_by_id: { id: 7, email: 'me@example.org', created_at: '2026-01-02T03:04:05.000Z' },
      account_confirm_email_change: { email: 'new@example.org', userId: 7 },
      account_former_emails: [{ userId: 7, email: 'new@example.org', former: ['old@example.org'] }],
    });
    auth = service({ account_export: { connectedApps: [] }, user_apps: [{ clientId: 'app' }] });
    ownership = service({
      account_export: {
        devices: [],
        attachments: [
          { id: 'a1', originalName: 'invoice.pdf', storageKey: 'private/tracking/a1.pdf' },
          { id: 'a2', originalName: 'gone.jpg', storageKey: 'private/tracking/a2.jpg' },
        ],
      },
      account_forget: { storageKeys: ['k1', 'k2'] },
    });
    journeys = service({ account_export: { journeys: [], records: [] } });
    devices = service({ account_export: { models: [] } });
    repairers = service({ account_export: { repairers: [] } });
    apiCatalog = service({ account_export: { submitted: [{ id: 't1' }] } });
    notifications = service({ account_export: { tutorialAlerts: [{ id: 's1' }] } });
    storage = {
      getFile: jest.fn(async (key: string) => {
        if (key.endsWith('a2.jpg')) throw new Error('missing');
        return Buffer.from('PDF');
      }),
      deleteFile: jest.fn(),
    };
    sessions = { forget: jest.fn() };
    journal = { record: jest.fn() };
    const formerEmails = new FormerEmailsService(users as never, ownership as never, notifications as never);
    controller = new AccountController(
      users as never,
      auth as never,
      ownership as never,
      journeys as never,
      devices as never,
      repairers as never,
      apiCatalog as never,
      notifications as never,
      storage as never,
      sessions as never,
      new AccountDeletionService(
        users as never,
        auth as never,
        ownership as never,
        journeys as never,
        devices as never,
        repairers as never,
        apiCatalog as never,
        notifications as never,
        new DeletedFilesService(ownership as never, storage as never),
        sessions as never,
        journal as never,
        formerEmails,
      ),
      formerEmails,
    );
  });

  describe('ownAccount', () => {
    it("is the site's own session, never an application's", () => {
      expect(ownAccount({ user: { id: 7 } })).toBe(7);
      expect(ownAccount({ user: { id: 7 }, client: {} } as never)).toBe(7);
      expect(() => ownAccount({ user: { id: 7 }, scope: 'user.me' })).toThrow(ForbiddenException);
      expect(() => ownAccount({ user: { id: 7 }, scope: undefined })).toThrow(ForbiddenException);
      expect(() => ownAccount({ user: { id: 7, isOAuth2: true } })).toThrow(ForbiddenException);
      expect(() => ownAccount({ user: {} })).toThrow(UnauthorizedException);
      expect(() => ownAccount({})).toThrow(UnauthorizedException);
    });
  });

  it('exports every service, the files inside, as a file to download', async () => {
    const res = { set: jest.fn() };
    const data = await controller.export(me, res as never);
    expect(res.set).toHaveBeenCalledWith(
      'Content-Disposition',
      expect.stringMatching(/^attachment; filename="service-hub-data-\d{4}-\d{2}-\d{2}\.json"$/),
    );
    expect(notifications.send).toHaveBeenCalledWith({ cmd: 'account_export' }, { email: 'me@example.org' });
    expect(ownership.send).toHaveBeenCalledWith(
      { cmd: 'account_export' },
      { userId: 7, email: 'me@example.org' },
    );
    expect(data).toEqual(
      expect.objectContaining({
        account: { email: 'me@example.org' },
        apiTools: [{ id: 't1' }],
        tutorialAlerts: [{ id: 's1' }],
        applications: { connectedApps: [] },
        repairJourneys: { journeys: [], records: [] },
      }),
    );
    expect((data.devices as { attachments: unknown[] }).attachments).toEqual([
      { id: 'a1', originalName: 'invoice.pdf', content: Buffer.from('PDF').toString('base64') },
      { id: 'a2', originalName: 'gone.jpg', content: null },
    ]);
  });

  it('changes the password, the address and the language of its own account', async () => {
    await controller.changePassword(me, { current: 'a', next: 'b' });
    expect(users.send).toHaveBeenCalledWith(
      { cmd: 'account_change_password' },
      { userId: 7, current: 'a', next: 'b' },
    );
    // Its other tokens are checked again at once.
    expect(sessions.forget).toHaveBeenCalledWith(7);
    await controller.requestEmailChange(me, { email: 'new@example.org', password: 'p' }, 'fr-BE,fr');
    expect(users.send).toHaveBeenCalledWith(
      { cmd: 'account_request_email_change' },
      { userId: 7, email: 'new@example.org', password: 'p', locale: 'fr' },
    );
    // The previous address is not sent back to whoever holds the link.
    await expect(controller.confirmEmailChange({ token: 't' })).resolves.toEqual({ email: 'new@example.org' });
    expect(users.send).toHaveBeenCalledWith({ cmd: 'account_confirm_email_change' }, { token: 't' });
    for (const client of [ownership, notifications]) {
      expect(client.send).toHaveBeenCalledWith(
        { cmd: 'account_email_changed' },
        { from: 'old@example.org', to: 'new@example.org' },
      );
    }
    expect(users.send).toHaveBeenCalledWith(
      { cmd: 'account_former_emails_carried' },
      { userId: 7, former: ['old@example.org'] },
    );
    await expect(controller.setLanguage(me, { language: 'nl' })).resolves.toEqual({ language: 'nl' });
    expect(users.send).toHaveBeenCalledWith(
      { cmd: 'update_profile' },
      { userId: 7, profile: { language: 'nl' } },
    );
  });

  it('keeps an address changed when a service cannot follow, and says so in the log', async () => {
    notifications.send.mockReturnValueOnce(throwError(() => new Error('down')));
    await expect(controller.confirmEmailChange({ token: 't' })).resolves.toEqual({ email: 'new@example.org' });
    expect(Logger.prototype.error).toHaveBeenCalledWith(
      'Email change of account 7 not carried yet',
      expect.anything(),
    );
    // Kept, to be tried again every night.
    expect(users.send).not.toHaveBeenCalledWith({ cmd: 'account_former_emails_carried' }, expect.anything());
  });

  it('carries every change of address left, past one that fails', async () => {
    users = service({
      account_former_emails: [
        { userId: 7, email: 'new@example.org', former: ['a@example.org', 'b@example.org'] },
        { userId: 8, email: 'other@example.org', former: ['c@example.org'] },
      ],
      account_former_emails_carried: { success: true },
    });
    ownership.send.mockReturnValueOnce(throwError(() => new Error('down')));
    const carrier = new FormerEmailsService(users as never, ownership as never, notifications as never);
    await expect(carrier.carry()).rejects.toThrow('down');
    expect(users.send.mock.calls).toEqual([
      [{ cmd: 'account_former_emails' }, { userId: undefined }],
      [{ cmd: 'account_former_emails_carried' }, { userId: 8, former: ['c@example.org'] }],
    ]);
  });

  it("passes a refusal's status on", async () => {
    users.send.mockReturnValueOnce(throwError(() => ({ message: 'WRONG_PASSWORD', status: 400 })));
    await expect(controller.changePassword(me, { current: 'x', next: 'y' })).rejects.toMatchObject({
      message: 'WRONG_PASSWORD',
      status: 400,
    });
  });

  it('asks for a deletion link, leaves the organization, lists and cuts applications', async () => {
    await controller.requestDeletion(me, 'de');
    expect(users.send).toHaveBeenCalledWith({ cmd: 'account_request_deletion' }, { userId: 7, locale: 'de' });
    await controller.leaveOrganization(me);
    expect(users.send).toHaveBeenCalledWith({ cmd: 'organization_leave' }, { userId: 7 });
    await expect(controller.apps(me)).resolves.toEqual([{ clientId: 'app' }]);
    await controller.revokeApp(me, 'app');
    expect(auth.send).toHaveBeenCalledWith({ cmd: 'revoke_user_app' }, { userId: 7, clientId: 'app' });
  });

  it('deletes in order, sessions first and the account last, a file left counted', async () => {
    storage.deleteFile.mockRejectedValueOnce(new Error('gone'));
    await expect(controller.confirmDeletion({ token: 't' })).resolves.toEqual({
      deleted: true,
      filesLeft: 1,
      userId: 7,
    });
    const order = [users, auth, ownership, journeys, devices, repairers, apiCatalog, notifications]
      .flatMap((client) => client.send.mock.calls.map(([pattern, payload], i) => ({
        cmd: pattern.cmd,
        payload,
        at: client.send.mock.invocationCallOrder[i],
      })))
      .sort((a, b) => a.at - b.at)
      .map(({ cmd, payload }) => [cmd, payload]);
    expect(order).toEqual([
      ['account_deletion_target', { token: 't' }],
      ['find_user_by_id', 7],
      ['account_end_sessions', { userId: 7 }],
      ['account_former_emails', { userId: 7 }],
      ['account_email_changed', { from: 'old@example.org', to: 'new@example.org' }],
      ['account_email_changed', { from: 'old@example.org', to: 'new@example.org' }],
      ['account_former_emails_carried', { userId: 7, former: ['old@example.org'] }],
      ['account_forget', { userId: 7 }],
      ['account_forget', { userId: 7, email: 'me@example.org' }],
      ['deleted_files_done', { storageKeys: ['k2'] }],
      ['account_forget', { userId: 7 }],
      ['account_forget', { userId: 7 }],
      ['account_forget', { userId: 7 }],
      ['account_forget', { userId: 7 }],
      ['account_forget', { email: 'me@example.org' }],
      ['account_forget', { userId: 7 }],
    ]);
    expect(storage.deleteFile.mock.calls).toEqual([['k1'], ['k2']]);
    expect(sessions.forget).toHaveBeenCalledWith(7);
    // Before anything goes, so that a restored dump or a stop halfway is made up for.
    expect(journal.record).toHaveBeenCalledWith({ account: 7, created: '2026-01-02T03:04:05.000Z' });
    expect(journal.record.mock.invocationCallOrder[0]).toBeLessThan(users.send.mock.invocationCallOrder[2]);
  });

  it('refuses a bad link, and stops at a failing step, saying which', async () => {
    users.send.mockReturnValueOnce(
      throwError(() => ({ message: 'INVALID_OR_EXPIRED_TOKEN', status: 400 })),
    );
    await expect(controller.confirmDeletion({ token: 'x' })).rejects.toMatchObject({ status: 400 });
    devices.send.mockReturnValueOnce(throwError(() => new Error('down')));
    await expect(controller.confirmDeletion({ token: 't' })).rejects.toThrow(
      /Deletion stopped at catalogue: down/,
    );
    expect(users.send).not.toHaveBeenCalledWith({ cmd: 'account_forget' }, { userId: 7 });
  });

  it('validates what it is sent', async () => {
    const email = await validate(plainToInstance(ChangeEmailDto, { email: 'nope', password: '' }));
    expect(email.map((e) => e.property).sort()).toEqual(['email', 'password']);
    expect(await validate(plainToInstance(LanguageDto, { language: 'es' }))).toHaveLength(1);
    expect(await validate(plainToInstance(LanguageDto, { language: 'fr' }))).toHaveLength(0);
  });
});
