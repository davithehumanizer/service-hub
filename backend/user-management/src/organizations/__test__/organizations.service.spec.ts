import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { OrganizationsService } from '../organizations.service';

const organization = {
  id: 'org-1',
  name: 'Atelier <Nord>',
  code: 'ATN',
  createdAt: new Date('2026-12-01'),
};
const hashOf = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const later = () => new Date(Date.now() + 86_400_000);

const repository = () => ({
  find: jest.fn(async (_options?: object): Promise<unknown[]> => []),
  findOne: jest.fn(async (_options?: object): Promise<unknown> => null),
  create: jest.fn((row: object) => ({ ...row })),
  save: jest.fn(async (row: object): Promise<Record<string, unknown>> => ({
    createdAt: new Date(),
    ...row,
  })),
  update: jest.fn(async () => ({})),
  delete: jest.fn(async () => ({})),
  count: jest.fn(async () => 0),
});

describe('OrganizationsService', () => {
  let organizations: ReturnType<typeof repository>;
  let members: ReturnType<typeof repository> & {
    manager: { transaction: jest.Mock };
  };
  let invitations: ReturnType<typeof repository>;
  let users: ReturnType<typeof repository> & { createQueryBuilder: jest.Mock };
  let sendAwaited: jest.Mock;
  let byEmail: unknown;
  let transaction: { save: jest.Mock; create: jest.Mock; update: jest.Mock };
  let service: OrganizationsService;

  /** The signed-in user is a member of organization, as `role`. */
  const as = (role: 'manager' | 'member' | null) =>
    members.findOne.mockImplementation(async (options?: object) => {
      const where = (options as { where: Record<string, unknown> }).where;
      if (role && where.userId === 7) {
        return { id: 'm-7', organizationId: 'org-1', userId: 7, role, organization };
      }
      return null;
    });

  beforeEach(() => {
    organizations = repository();
    transaction = {
      save: jest.fn(async (row: object) => row),
      create: jest.fn((_entity: unknown, row: object) => row),
      update: jest.fn(async () => ({})),
    };
    members = Object.assign(repository(), {
      manager: {
        transaction: jest.fn(async (work: (m: object) => Promise<void>) =>
          work(transaction),
        ),
      },
    });
    invitations = repository();
    byEmail = null;
    users = Object.assign(repository(), {
      createQueryBuilder: jest.fn(() => ({
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn(async () => byEmail),
      })),
    });
    sendAwaited = jest.fn(async () => true);
    service = new OrganizationsService(
      organizations as never,
      members as never,
      invitations as never,
      users as never,
      { sendAwaited } as never,
      { get: () => 'https://hub.example' } as never,
    );
  });

  describe('membership', () => {
    it('gives the organization and the role', async () => {
      as('member');
      await expect(service.membership(7)).resolves.toEqual({
        organizationId: 'org-1',
        code: 'ATN',
        name: 'Atelier <Nord>',
        role: 'member',
      });
    });

    it('is null for someone in none', async () => {
      as(null);
      await expect(service.membership(7)).resolves.toBeNull();
    });
  });

  describe('create', () => {
    const input = { name: ' Atelier Nord ', code: ' atn ', managerEmail: 'Boss@Example.org ' };

    it('creates it with its code in capitals, and invites its first manager', async () => {
      organizations.save.mockImplementation(async (row: object) => ({ id: 'org-1', ...row }));
      invitations.save.mockImplementation(async (row: object) => ({
        id: 'inv-1',
        createdAt: new Date(),
        ...row,
      }));
      const created = await service.create(input, 1, 'fr');
      expect(organizations.create).toHaveBeenCalledWith({ name: 'Atelier Nord', code: 'ATN' });
      expect(created.invitation).toMatchObject({
        email: 'boss@example.org',
        role: 'manager',
        status: 'pending',
      });
      const token = created.link.split('#')[1];
      expect(created.link).toBe(`https://hub.example/app/tracking/invitation#${token}`);
      // Only the hash is kept.
      expect(invitations.save.mock.calls[0][0]).toMatchObject({ tokenHash: hashOf(token) });
      expect(JSON.stringify(invitations.save.mock.calls)).not.toContain(token);
      expect(sendAwaited).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'boss@example.org',
          subject: 'Rejoignez Atelier Nord sur le Service Hub',
        }),
      );
      expect(created.emailSent).toBe(true);
    });

    it.each(['S', 'TOOLONG', 'A-B', 'sh'])('refuses the code %s', async (code) => {
      await expect(service.create({ ...input, code }, 1)).rejects.toThrow(
        new BadRequestException('ORGANIZATION_CODE_INVALID'),
      );
    });

    it('refuses an empty name', async () => {
      await expect(service.create({ ...input, name: '  ' }, 1)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('refuses a code already taken, checked or raced', async () => {
      organizations.findOne.mockResolvedValueOnce(organization);
      await expect(service.create(input, 1)).rejects.toThrow(
        new ConflictException('ORGANIZATION_CODE_TAKEN'),
      );
      organizations.save.mockRejectedValueOnce({ constraint: 'IDX_organizations_code' });
      await expect(service.create(input, 1)).rejects.toThrow(ConflictException);
      organizations.save.mockRejectedValueOnce(new Error('down'));
      await expect(service.create(input, 1)).rejects.toThrow('down');
    });
  });

  it('renames, keeping the code', async () => {
    organizations.findOne.mockResolvedValue({ ...organization });
    await expect(service.rename('org-1', ' Nouveau ')).resolves.toMatchObject({
      name: 'Nouveau',
      code: 'ATN',
    });
    await expect(service.rename('org-1', ' ')).rejects.toThrow(BadRequestException);
    organizations.findOne.mockResolvedValue(null);
    await expect(service.rename('nope', 'X')).rejects.toThrow(NotFoundException);
  });

  it('lists every organization with its team and invitations', async () => {
    organizations.find.mockResolvedValue([organization]);
    members.find.mockResolvedValue([
      { organizationId: 'org-1', role: 'manager', user: { email: 'boss@example.org' } },
      { organizationId: 'org-1', role: 'member', user: { email: 'tech@example.org' } },
    ]);
    invitations.find.mockResolvedValue([
      { id: 'i', organizationId: 'org-1', email: 'new@example.org', role: 'member', status: 'pending', expiresAt: new Date(0) },
    ]);
    const [listed] = await service.list();
    expect(listed).toMatchObject({
      code: 'ATN',
      members: 2,
      managers: ['boss@example.org'],
      invitations: [{ email: 'new@example.org', status: 'expired' }],
    });
    organizations.find.mockResolvedValue([]);
    await expect(service.list()).resolves.toEqual([]);
  });

  it('names organizations by id', async () => {
    organizations.find.mockResolvedValue([organization]);
    await expect(service.names(['org-1', 'gone'])).resolves.toEqual({
      'org-1': 'Atelier <Nord>',
    });
    organizations.find.mockClear();
    await expect(service.names([])).resolves.toEqual({});
    expect(organizations.find).not.toHaveBeenCalled();
  });

  it('lets the administrator invite a manager into an organization', async () => {
    organizations.findOne.mockResolvedValue(organization);
    const sent = await service.adminInvite('org-1', 'boss@example.org', 1);
    expect(sent.invitation.role).toBe('manager');
  });

  describe('members', () => {
    it('shows the team to any member', async () => {
      as('member');
      members.find.mockResolvedValue([
        { userId: 7, role: 'member', createdAt: new Date(), user: { email: 'a@example.org', profile: { firstName: 'Ana', lastName: 'B' } } },
        { userId: 8, role: 'manager', createdAt: new Date(), user: null },
      ]);
      const listed = await service.memberList('org-1', 7);
      expect(listed[0]).toMatchObject({ userId: 7, email: 'a@example.org', firstName: 'Ana' });
      expect(listed[1]).toMatchObject({ userId: 8, email: null, firstName: null });
    });

    it('hides it from anyone else, as if it did not exist', async () => {
      as(null);
      await expect(service.memberList('org-1', 7)).rejects.toThrow(NotFoundException);
    });

    it('lets only a manager change a role or remove someone', async () => {
      as('member');
      await expect(service.changeRole('org-1', 7, 8, 'manager')).rejects.toThrow(
        new ForbiddenException('MANAGERS_ONLY'),
      );
      await expect(service.removeMember('org-1', 7, 8)).rejects.toThrow(ForbiddenException);
    });

    it('changes a role, never leaving the organization without a manager', async () => {
      const other = { id: 'm-8', organizationId: 'org-1', userId: 8, role: 'manager' };
      members.findOne.mockImplementation(async (options?: object) => {
        const where = (options as { where: { userId: number } }).where;
        return where.userId === 7
          ? { id: 'm-7', organizationId: 'org-1', userId: 7, role: 'manager', organization }
          : where.userId === 8
            ? other
            : null;
      });
      members.count.mockResolvedValue(1);
      await expect(service.changeRole('org-1', 7, 8, 'member')).rejects.toThrow(
        new ConflictException('LAST_MANAGER'),
      );
      members.count.mockResolvedValue(2);
      await expect(service.changeRole('org-1', 7, 8, 'member')).resolves.toEqual({ success: true });
      expect(members.save).toHaveBeenCalledWith(expect.objectContaining({ userId: 8, role: 'member' }));
      // The same role changes nothing.
      members.save.mockClear();
      await service.changeRole('org-1', 7, 8, 'member');
      expect(members.save).not.toHaveBeenCalled();
      await expect(service.changeRole('org-1', 7, 8, 'owner' as never)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.changeRole('org-1', 7, 9, 'member')).rejects.toThrow(
        new NotFoundException('MEMBER_NOT_FOUND'),
      );
    });

    it('removes a member; the last manager stays', async () => {
      as('manager');
      await expect(service.removeMember('org-1', 7, 7)).rejects.toThrow(
        new ConflictException('LAST_MANAGER'),
      );
      members.count.mockResolvedValue(2);
      await expect(service.removeMember('org-1', 7, 7)).resolves.toEqual({ success: true });
      expect(members.delete).toHaveBeenCalledWith('m-7');
    });

    it('lets a member leave on their own; the last manager stays', async () => {
      as('manager');
      await expect(service.leave(7)).rejects.toThrow(new ConflictException('LAST_MANAGER'));
      members.count.mockResolvedValue(2);
      await expect(service.leave(7)).resolves.toEqual({ success: true });
      expect(members.delete).toHaveBeenCalledWith('m-7');
      as(null);
      await expect(service.leave(7)).rejects.toThrow(new NotFoundException('MEMBER_NOT_FOUND'));
    });
  });

  describe('invitations', () => {
    beforeEach(() => {
      as('manager');
      invitations.save.mockImplementation(async (row: object) => ({
        id: 'inv-1',
        createdAt: new Date(),
        ...row,
      }));
    });

    it('invites, replacing an invitation still waiting for the same address', async () => {
      const sent = await service.invite('org-1', 7, ' Tech@Example.org', 'member', 'nl');
      expect(invitations.update).toHaveBeenCalledWith(
        { organizationId: 'org-1', email: 'tech@example.org', status: 'pending' },
        expect.objectContaining({ status: 'cancelled' }),
      );
      expect(sent.invitation).toMatchObject({ email: 'tech@example.org', role: 'member' });
      expect(sendAwaited.mock.calls[0][0].subject).toContain('Word lid van');
    });

    it('says when the email did not leave, and still gives the link', async () => {
      sendAwaited.mockResolvedValue(false);
      const sent = await service.invite('org-1', 7, 'tech@example.org', 'member');
      expect(sent.emailSent).toBe(false);
      expect(sent.link).toContain('#');
    });

    it('refuses someone already in the team, or an unknown role', async () => {
      byEmail = { id: 7 };
      await expect(service.invite('org-1', 7, 'me@example.org', 'member')).rejects.toThrow(
        new ConflictException('ALREADY_MEMBER'),
      );
      byEmail = null;
      await expect(service.invite('org-1', 7, 'x@example.org', 'owner' as never)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('lists, cancels and renews those waiting', async () => {
      const waiting = {
        id: 'inv-1',
        organizationId: 'org-1',
        email: 'tech@example.org',
        role: 'member',
        status: 'pending',
        tokenHash: 'old',
        expiresAt: later(),
        createdAt: new Date(),
      };
      invitations.find.mockResolvedValue([waiting]);
      await expect(service.invitationList('org-1', 7)).resolves.toMatchObject([
        { id: 'inv-1', status: 'pending' },
      ]);

      invitations.findOne.mockResolvedValue({ ...waiting });
      const renewed = await service.resend('org-1', 7, 'inv-1', 'en', false);
      expect(sendAwaited).not.toHaveBeenCalled();
      expect(renewed.emailSent).toBe(false);
      expect(invitations.save.mock.calls[0][0]).not.toMatchObject({ tokenHash: 'old' });

      await expect(service.cancel('org-1', 7, 'inv-1')).resolves.toEqual({ success: true });
      expect(invitations.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'cancelled' }),
      );

      invitations.findOne.mockResolvedValue(null);
      await expect(service.cancel('org-1', 7, 'gone')).rejects.toThrow(
        new NotFoundException('INVITATION_NOT_FOUND'),
      );
    });
  });

  describe('answering an invitation', () => {
    const token = 'the-token';
    const invitation = (over: object = {}) => ({
      id: 'inv-1',
      organizationId: 'org-1',
      organization,
      email: 'tech@example.org',
      role: 'member',
      status: 'pending',
      expiresAt: later(),
      ...over,
    });

    beforeEach(() => {
      as(null);
      users.findOne.mockResolvedValue({ id: 7, email: 'Tech@Example.org' });
    });

    it('finds it by the hash of its token only', async () => {
      invitations.findOne.mockResolvedValue(invitation());
      const seen = await service.lookup(token, 7);
      expect(invitations.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: hashOf(token) } }),
      );
      expect(seen).toMatchObject({
        organization: { name: 'Atelier <Nord>', code: 'ATN' },
        status: 'pending',
        forThisAccount: true,
        membership: null,
      });
      invitations.findOne.mockResolvedValue(null);
      await expect(service.lookup('wrong', 7)).rejects.toThrow(NotFoundException);
      await expect(service.lookup('', 7)).rejects.toThrow(NotFoundException);
    });

    it('is accepted by the account of its address, in one transaction', async () => {
      invitations.findOne.mockResolvedValue(invitation());
      members.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ organizationId: 'org-1', role: 'member', organization });
      await expect(service.accept(token, 7)).resolves.toMatchObject({
        organizationId: 'org-1',
        role: 'member',
      });
      expect(transaction.save).toHaveBeenCalledWith({
        organizationId: 'org-1',
        userId: 7,
        role: 'member',
      });
      expect(transaction.update).toHaveBeenCalledWith(
        expect.anything(),
        'inv-1',
        expect.objectContaining({ status: 'accepted' }),
      );
    });

    it('is useless to anyone else', async () => {
      invitations.findOne.mockResolvedValue(invitation());
      users.findOne.mockResolvedValue({ id: 7, email: 'someone@example.org' });
      await expect(service.accept(token, 7)).rejects.toThrow(
        new ForbiddenException('INVITATION_FOR_ANOTHER_EMAIL'),
      );
      await expect(service.decline(token, 7)).rejects.toThrow(ForbiddenException);
      users.findOne.mockResolvedValue(null);
      await expect(service.accept(token, 7)).rejects.toThrow(ForbiddenException);
    });

    it('cannot be answered once expired or closed', async () => {
      invitations.findOne.mockResolvedValue(invitation({ expiresAt: new Date(0) }));
      await expect(service.accept(token, 7)).rejects.toThrow(
        new GoneException('INVITATION_EXPIRED'),
      );
      invitations.findOne.mockResolvedValue(invitation({ status: 'cancelled' }));
      await expect(service.accept(token, 7)).rejects.toThrow(
        new GoneException('INVITATION_CLOSED'),
      );
    });

    it('cannot make anyone a member of two organizations', async () => {
      invitations.findOne.mockResolvedValue(invitation());
      members.findOne.mockResolvedValueOnce({ organizationId: 'org-2' });
      await expect(service.accept(token, 7)).rejects.toThrow(
        new ConflictException('ALREADY_IN_AN_ORGANIZATION'),
      );
      // Two acceptances at once: the unique index decides.
      members.manager.transaction.mockRejectedValueOnce({
        constraint: 'IDX_organization_members_user',
      });
      await expect(service.accept(token, 7)).rejects.toThrow(ConflictException);
      members.manager.transaction.mockRejectedValueOnce(new Error('down'));
      await expect(service.accept(token, 7)).rejects.toThrow('down');
    });

    it('is declined', async () => {
      invitations.findOne.mockResolvedValue(invitation());
      await expect(service.decline(token, 7)).resolves.toEqual({ success: true });
      expect(invitations.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'declined' }),
      );
    });
  });

  describe('a device transfer', () => {
    const transfer = {
      token: 'tok',
      toEmail: 'sam@example.org',
      locale: 'fr',
      device: 'Apple iPhone 14',
      code: 'ATN-Z9XWRW',
      fromUserId: null,
      fromOrganizationId: 'org-1',
    };

    it('emails the link from the organization holding the device, and gives the link back', async () => {
      organizations.findOne.mockResolvedValueOnce(organization);
      const sent = await service.sendTransfer(transfer);
      expect(sent).toEqual({
        emailSent: true,
        link: 'https://hub.example/app/tracking/transfer#tok',
      });
      const mail = sendAwaited.mock.calls[0][0] as { to: string; subject: string };
      expect(mail.to).toBe('sam@example.org');
      expect(mail.subject).toBe('Atelier <Nord> vous transfère un appareil sur le Service Hub');
    });

    it('names a person by their name, or else by their address', async () => {
      users.findOne.mockResolvedValueOnce({
        email: 'lea@example.org',
        profile: { firstName: 'Léa', lastName: 'Martin' },
      });
      await service.sendTransfer({ ...transfer, fromUserId: 7, fromOrganizationId: null });
      users.findOne.mockResolvedValueOnce({ email: 'lea@example.org', profile: {} });
      await service.sendTransfer({ ...transfer, fromUserId: 7, fromOrganizationId: null });
      const subjects = sendAwaited.mock.calls.map((c) => (c[0] as { subject: string }).subject);
      expect(subjects[0].startsWith('Léa Martin ')).toBe(true);
      expect(subjects[1].startsWith('lea@example.org ')).toBe(true);
    });

    it('only gives the link back when asked not to email it', async () => {
      const sent = await service.sendTransfer({ ...transfer, sendEmail: false });
      expect(sent.emailSent).toBe(false);
      expect(sent.link).toContain('#tok');
      expect(sendAwaited).not.toHaveBeenCalled();
    });
  });
});
