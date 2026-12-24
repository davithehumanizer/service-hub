import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { AccountService, isStrongPassword } from '../account.service';
import { hashOf } from '../user.service';

describe('AccountService', () => {
  let users: Record<string, jest.Mock> & { manager: Record<string, jest.Mock> };
  let userService: Record<string, jest.Mock>;
  let refreshTokens: Record<string, jest.Mock>;
  let query: jest.Mock;
  let count: number;
  let service: AccountService;

  beforeEach(async () => {
    query = jest.fn();
    count = 0;
    const manager = {
      query,
      transaction: jest.fn(async (work: (m: object) => Promise<void>) => work({ query })),
    };
    users = {
      update: jest.fn(),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        getCount: jest.fn(async () => count),
      })),
      manager,
    } as never;
    userService = {
      passwordHashOf: jest.fn(async () => bcrypt.hash('Old-pass1', 4)),
      findById: jest.fn(async (id: number) => ({
        id,
        email: 'me@example.org',
        profile: { language: 'fr' },
      })),
      sendAwaited: jest.fn(async () => true),
    };
    refreshTokens = { revokeAllForUser: jest.fn() };
    service = new AccountService(
      users as never,
      userService as never,
      refreshTokens as never,
      { get: () => 'https://hub.example' } as never,
    );
  });

  const sentLink = () => {
    const mail = userService.sendAwaited.mock.calls.at(-1)[0];
    return { mail, token: mail.text.split('#')[1] };
  };

  it('knows a strong password', () => {
    expect(isStrongPassword('Abcdef1!')).toBe(true);
    expect(isStrongPassword('abcdefgh')).toBe(false);
    expect(isStrongPassword(undefined as never)).toBe(false);
  });

  describe('password', () => {
    it('asks for the current one, a strong new one, and ends every session', async () => {
      await expect(service.changePassword(7, 'wrong', 'New-pass1')).rejects.toThrow(
        new BadRequestException('WRONG_PASSWORD'),
      );
      await expect(service.changePassword(7, 'Old-pass1', 'weak')).rejects.toThrow(
        new BadRequestException('PASSWORD_TOO_WEAK'),
      );
      expect(users.update).not.toHaveBeenCalled();
      await service.changePassword(7, 'Old-pass1', 'New-pass1');
      const { password, sessionsEndedAt } = users.update.mock.calls[0][1];
      expect(await bcrypt.compare('New-pass1', password)).toBe(true);
      expect(sessionsEndedAt).toEqual(expect.any(Date));
      expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(7);
    });
  });

  describe('email address', () => {
    it('sends a link to the new address, which changes nothing yet', async () => {
      count = 1;
      await expect(
        service.requestEmailChange(7, 'Taken@example.org', 'Old-pass1'),
      ).rejects.toThrow(new ConflictException('EMAIL_TAKEN'));
      await expect(service.requestEmailChange(7, ' ', 'Old-pass1')).rejects.toThrow(
        new BadRequestException('EMAIL_REQUIRED'),
      );
      count = 0;
      await expect(
        service.requestEmailChange(7, ' new@example.org ', 'Old-pass1', 'nl'),
      ).resolves.toEqual({ sent: true });
      const { mail, token } = sentLink();
      expect(mail).toEqual(
        expect.objectContaining({ to: 'new@example.org', language: 'fr' }),
      );
      expect(mail.text).toContain('https://hub.example/confirm-email#');
      expect(users.update).toHaveBeenCalledWith(7, {
        pendingEmail: 'new@example.org',
        emailChangeToken: hashOf(token),
        emailChangeTokenExpiresAt: expect.any(Date),
      });
    });

    it('changes it when the link is followed, and tells the previous address', async () => {
      users.findOne.mockResolvedValue(null);
      await expect(service.confirmEmailChange('nope')).rejects.toThrow(
        new BadRequestException('INVALID_OR_EXPIRED_TOKEN'),
      );
      await expect(service.confirmEmailChange('')).rejects.toThrow(BadRequestException);
      users.findOne.mockResolvedValue({ id: 7, email: 'old@example.org', pendingEmail: 'new@example.org' });
      count = 1;
      await expect(service.confirmEmailChange('t')).rejects.toThrow(ConflictException);
      count = 0;
      await expect(service.confirmEmailChange('t')).resolves.toEqual({
        email: 'new@example.org',
        userId: 7,
      });
      // The invitations sent to the previous address follow it.
      expect(query).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE organization_invitations SET email = $2'),
        ['old@example.org', 'new@example.org'],
      );
      expect(users.findOne.mock.calls.at(-1)[0].where.emailChangeToken).toBe(hashOf('t'));
      expect(users.update).toHaveBeenCalledWith(7, expect.objectContaining({
        email: 'new@example.org',
        pendingEmail: null,
        emailChangeToken: null,
        // Links left in the previous mailbox.
        deletionToken: null,
        resetToken: null,
      }));
      // The former one, as the database holds it, for the gateway to move.
      expect(users.update.mock.calls.at(-1)[1].formerEmails()).toBe('array_append("formerEmails", email::text)');
      expect(sentLink().mail).toEqual(expect.objectContaining({
        to: 'old@example.org',
        subject: 'L’adresse e-mail de votre compte a changé',
      }));
    });

    it('lists the former addresses still to be moved, and drops those that were', async () => {
      query.mockResolvedValue([{ userId: 7, email: 'new@example.org', former: ['old@example.org'] }]);
      await expect(service.formerEmails(7)).resolves.toHaveLength(1);
      await service.formerEmails();
      expect(query.mock.calls.map(([, params]) => params)).toEqual([[7], [null]]);
      await service.formerEmailsCarried(7, ['old@example.org']);
      expect(query).toHaveBeenLastCalledWith(
        expect.stringContaining('WHERE e <> ALL($2::text[])'),
        [7, ['old@example.org']],
      );
    });
  });

  describe('deletion', () => {
    it('mails a link in the account language, and deletes nothing', async () => {
      query.mockResolvedValue([]);
      await expect(service.requestDeletion(7, 'de')).resolves.toEqual({ sent: true });
      const { mail, token } = sentLink();
      expect(mail.to).toBe('me@example.org');
      expect(mail.subject).toBe('Confirmez la suppression de votre compte');
      expect(users.update).toHaveBeenCalledWith(7, {
        deletionToken: hashOf(token),
        deletionTokenExpiresAt: expect.any(Date),
      });
      expect(query.mock.calls.map(([text]) => text).join(' ')).not.toMatch(/DELETE|UPDATE/);
      userService.findById.mockResolvedValue(null);
      await expect(service.requestDeletion(8)).rejects.toThrow(NotFoundException);
    });

    it('names the account of a link while it works', async () => {
      query.mockResolvedValue([]);
      users.findOne.mockResolvedValue(null);
      await expect(service.deletionTarget('t')).rejects.toThrow(BadRequestException);
      await expect(service.deletionTarget('')).rejects.toThrow(BadRequestException);
      users.findOne.mockResolvedValue({ id: 7, email: 'me@example.org' });
      await expect(service.deletionTarget('t')).resolves.toEqual({ userId: 7, email: 'me@example.org' });
      expect(users.findOne.mock.calls.at(-1)[0].where.deletionToken).toBe(hashOf('t'));
    });

    it('ends the sessions first', async () => {
      await service.endSessions(7);
      expect(users.update).toHaveBeenCalledWith(7, { sessionsEndedAt: expect.any(Date) });
      expect(refreshTokens.revokeAllForUser).toHaveBeenCalledWith(7);
    });

    it('waits for the last manager of an organization with members to name another', async () => {
      users.findOne.mockResolvedValue({ id: 7, email: 'me@example.org' });
      const organization = (role: string, managers: number, members: number) =>
        query.mockReset()
          .mockResolvedValueOnce([{ organizationId: 'o1', role }])
          .mockResolvedValueOnce([{ managers, members }]);

      organization('manager', 1, 3);
      await expect(service.requestDeletion(7)).rejects.toThrow(new ConflictException('LAST_MANAGER'));
      expect(users.update).not.toHaveBeenCalled();
      organization('manager', 1, 3);
      await expect(service.deletionTarget('t')).rejects.toThrow(new ConflictException('LAST_MANAGER'));

      organization('manager', 2, 3);
      await expect(service.deletionTarget('t')).resolves.toEqual({ userId: 7, email: 'me@example.org' });
      // Alone in it, nobody is left without a manager.
      organization('manager', 1, 1);
      await expect(service.deletionTarget('t')).resolves.toEqual({ userId: 7, email: 'me@example.org' });
      organization('member', 1, 3);
      await expect(service.deletionTarget('t')).resolves.toEqual({ userId: 7, email: 'me@example.org' });
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('forgets the account, its profile and the invitations to its address', async () => {
      query.mockResolvedValueOnce([{ email: 'Me@example.org', profile_id: 3 }]);
      await service.forget(7);
      const sql = query.mock.calls.map(([text, params]) => [text.replace(/\s+/g, ' '), params]);
      expect(sql).toEqual([
        [expect.stringContaining('SELECT email, profile_id FROM users'), [7]],
        [expect.stringContaining('DELETE FROM user_refresh_tokens'), [7]],
        [expect.stringContaining('DELETE FROM organization_invitations'), ['Me@example.org']],
        [expect.stringContaining('SET "invitedByUserId" = NULL'), [7]],
        [expect.stringContaining('SET "decidedByUserId" = NULL'), [7]],
        [expect.stringContaining('DELETE FROM users'), [7]],
        [expect.stringContaining('DELETE FROM user_profiles'), [3]],
      ]);
    });

    it('does nothing for an account already gone', async () => {
      query.mockResolvedValueOnce([]);
      await service.forget(7);
      expect(query).toHaveBeenCalledTimes(1);
    });
  });

  describe('sessions', () => {
    it('names the second before which the tokens of an account are refused', async () => {
      users.findOne.mockResolvedValueOnce(null);
      await expect(service.sessions(7)).resolves.toEqual({ exists: false, validAfter: null });
      expect(query).not.toHaveBeenCalled();
      users.findOne.mockResolvedValueOnce({ id: 7, sessionsEndedAt: null });
      await expect(service.sessions(7)).resolves.toEqual({ exists: true, validAfter: null });
      // A token in use: the account is.
      expect(query).toHaveBeenCalledWith(expect.stringContaining('SET "lastActiveAt" = now()'), [7]);
      users.findOne.mockResolvedValueOnce({ id: 7, sessionsEndedAt: new Date('2026-12-18T12:00:00.700Z') });
      await expect(service.sessions(7)).resolves.toEqual({
        exists: true,
        validAfter: Date.parse('2026-12-18T12:00:00Z') / 1000,
      });
    });
  });

  describe('export', () => {
    it('gives the account, its profiles and its organizations', async () => {
      users.findOne.mockResolvedValue({
        id: 7,
        email: 'me@example.org',
        isVerified: true,
        created_at: new Date('2026-01-01'),
        role: { name: 'repairer', permissions: [] },
        profile: { id: 3, firstName: 'Ada', language: 'fr', onboardingCompleted: true },
        repairerProfile: { id: 9, businessName: 'Atelier' },
      });
      query
        .mockResolvedValueOnce([{ lastActiveAt: new Date('2026-12-01'), inactivityWarnedAt: null }])
        .mockResolvedValueOnce([{ name: 'Repair Café', role: 'member' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ name: 'Other' }]);
      const data = await service.export(7);
      expect(data.account).toEqual({
        email: 'me@example.org',
        role: 'repairer',
        verified: true,
        createdAt: new Date('2026-01-01'),
        lastActiveAt: new Date('2026-12-01'),
        inactivityWarnedAt: null,
      });
      expect(data.profile).toEqual(expect.objectContaining({ firstName: 'Ada', language: 'fr' }));
      expect(JSON.parse(JSON.stringify(data.repairerProfile))).toEqual({ businessName: 'Atelier' });
      expect(data.organization).toEqual({ name: 'Repair Café', role: 'member' });
      expect(data.organizationRequests).toEqual([{ name: 'Other' }]);
    });

    it('has nothing for an account that is not there', async () => {
      users.findOne.mockResolvedValue(null);
      await expect(service.export(7)).rejects.toThrow(NotFoundException);
      users.findOne.mockResolvedValue({ id: 7, email: 'x', role: null, profile: null });
      query.mockResolvedValue([]);
      const data = await service.export(7);
      expect([data.profile, data.repairerProfile, data.organization]).toEqual([null, null, null]);
    });
  });
});
