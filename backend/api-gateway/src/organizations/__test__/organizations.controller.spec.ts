import { Test, TestingModule } from '@nestjs/testing';
import { HttpStatus } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { of, throwError } from 'rxjs';
import { RoleCacheService } from 'src/roles/role-cache.service';
import { mockAuthService } from 'src/auth/__test__/mocks/auth-service.mock';
import { ActorResolver } from '../actor';
import {
  InvitationsController,
  OrganizationsController,
} from '../organizations.controller';
import { AdminOrganizationsController } from '../admin-organizations.controller';
import {
  ChangeRoleDto,
  CreateOrganizationDto,
  InvitationTokenDto,
  InviteMemberDto,
  ResendInvitationDto,
} from '../dto/organization.dto';

const ORG = '0f9c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const INVITATION = 'c3d4e5f6-0a1b-4c2d-8e3f-4a5b6c7d8e9f';

describe('Organizations routes', () => {
  const users = { send: jest.fn() };
  const user = { user: { id: 42 } };
  let organizations: OrganizationsController;
  let invitations: InvitationsController;
  let admin: AdminOrganizationsController;
  let actors: ActorResolver;

  beforeEach(async () => {
    jest.clearAllMocks();
    users.send.mockReturnValue(of({ success: true }));
    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrganizationsController, InvitationsController, AdminOrganizationsController],
      providers: [
        ActorResolver,
        { provide: 'USER_SERVICE', useValue: users },
        mockAuthService(),
        { provide: RoleCacheService, useValue: { getGuestRole: jest.fn() } },
      ],
    }).compile();
    organizations = module.get(OrganizationsController);
    invitations = module.get(InvitationsController);
    admin = module.get(AdminOrganizationsController);
    actors = module.get(ActorResolver);
  });

  const sent = (cmd: string) => users.send.mock.calls.find(([pattern]) => pattern.cmd === cmd)?.[1];

  describe('ActorResolver', () => {
    it("adds the user's organization, asked on every call", async () => {
      users.send.mockReturnValue(of({ organizationId: ORG, code: 'RC', name: 'Repair Café', role: 'manager' }));
      expect(await actors.of({ user: { sub: '42' } })).toEqual({
        userId: 42,
        organizationId: ORG,
        organizationCode: 'RC',
        orgRole: 'manager',
      });
      await actors.of(user);
      expect(users.send).toHaveBeenCalledTimes(2);
    });

    it('gives someone in no organization their own space only', async () => {
      users.send.mockReturnValue(of(null));
      expect(await actors.of(user)).toEqual({
        userId: 42,
        organizationId: null,
        organizationCode: null,
        orgRole: null,
      });
    });

    it('asks nothing for a guest', async () => {
      await expect(actors.of({ user: undefined })).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
      expect(users.send).not.toHaveBeenCalled();
    });
  });

  it("gives the signed-in user's organization, or null", async () => {
    users.send.mockReturnValue(of(null));
    expect(await organizations.me(user)).toEqual({ membership: null });
    expect(users.send).toHaveBeenCalledWith({ cmd: 'organization_membership' }, { userId: 42 });
  });

  it('passes the organization and the signed-in user on, for user-management to check', async () => {
    users.send.mockReturnValue(of([]));
    await organizations.members(user, ORG);
    expect(sent('organization_members')).toEqual({ organizationId: ORG, userId: 42 });

    await organizations.invitations(user, ORG);
    expect(sent('organization_invitations')).toEqual({ organizationId: ORG, userId: 42 });
  });

  it('changes a role and removes a member', async () => {
    await organizations.changeRole(user, ORG, 7, { role: 'manager' });
    expect(sent('organization_member_role')).toEqual({ organizationId: ORG, userId: 42, memberUserId: 7, role: 'manager' });

    await organizations.removeMember(user, ORG, 7);
    expect(sent('organization_member_remove')).toEqual({ organizationId: ORG, userId: 42, memberUserId: 7 });
  });

  it('invites in the language of the request', async () => {
    await organizations.invite(user, ORG, { email: 'lea@example.org', role: 'member' }, 'nl-BE,nl;q=0.9');
    expect(sent('organization_invite')).toEqual({
      organizationId: ORG,
      userId: 42,
      email: 'lea@example.org',
      role: 'member',
      locale: 'nl',
    });
  });

  it('cancels, and sends a new link by e-mail unless asked for one to copy', async () => {
    await organizations.cancel(user, ORG, INVITATION);
    expect(sent('organization_invitation_cancel')).toEqual({ organizationId: ORG, userId: 42, invitationId: INVITATION });

    await organizations.resend(user, ORG, INVITATION, {});
    expect(sent('organization_invitation_resend')).toMatchObject({ invitationId: INVITATION, sendEmail: true, locale: 'en' });

    users.send.mockClear();
    await organizations.resend(user, ORG, INVITATION, { sendEmail: false }, 'fr');
    expect(sent('organization_invitation_resend')).toMatchObject({ sendEmail: false, locale: 'fr' });
  });

  it("passes a manager-only refusal on with its status", async () => {
    users.send.mockReturnValue(throwError(() => ({ message: 'MANAGERS_ONLY', status: 403 })));
    await expect(organizations.removeMember(user, ORG, 7)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      message: 'MANAGERS_ONLY',
    });
  });

  it('answers an invitation with the token from the body', async () => {
    const token = 'k3J9-token-from-the-hash';
    await invitations.lookup(user, { token });
    expect(sent('invitation_lookup')).toEqual({ token, userId: 42 });

    await invitations.accept(user, { token });
    expect(sent('invitation_accept')).toEqual({ token, userId: 42 });

    await invitations.decline(user, { token });
    expect(sent('invitation_decline')).toEqual({ token, userId: 42 });
  });

  it('refuses an answer from a guest before asking anything', async () => {
    await expect(async () => invitations.accept({ user: undefined }, { token: 'x' })).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
    });
    expect(users.send).not.toHaveBeenCalled();
  });

  it('lets the administrator list, create, rename and invite a manager again', async () => {
    users.send.mockReturnValue(of([]));
    await admin.list();
    expect(sent('organizations_list')).toEqual({});

    await admin.create(user, { name: 'Repair Café', code: 'RC', managerEmail: 'lea@example.org' }, 'de');
    expect(sent('organization_create')).toEqual({
      name: 'Repair Café',
      code: 'RC',
      managerEmail: 'lea@example.org',
      userId: 42,
      locale: 'de',
    });

    await admin.rename(ORG, { name: 'Repair Café du Centre' });
    expect(sent('organization_rename')).toEqual({ organizationId: ORG, name: 'Repair Café du Centre' });

    await admin.invite(user, ORG, { email: 'tom@example.org' });
    expect(sent('organization_admin_invite')).toEqual({
      organizationId: ORG,
      userId: 42,
      email: 'tom@example.org',
      locale: 'en',
    });
  });

  describe('DTOs', () => {
    const errors = async (cls: any, body: object) =>
      (await validate(plainToInstance(cls, body), { whitelist: true })).map((e) => e.property);

    it('takes a code of 2 to 6 letters or digits, any case', async () => {
      const ok = plainToInstance(CreateOrganizationDto, { name: ' Repair Café ', code: ' rc2 ', managerEmail: 'lea@example.org' });
      expect(ok).toMatchObject({ name: 'Repair Café', code: 'RC2' });
      expect(await validate(ok)).toEqual([]);
      expect(await errors(CreateOrganizationDto, { name: 'X', code: 'R', managerEmail: 'lea@example.org' })).toEqual(['code']);
      expect(await errors(CreateOrganizationDto, { name: 'X', code: 'RC-1', managerEmail: 'lea@example.org' })).toEqual(['code']);
      expect(await errors(CreateOrganizationDto, { name: ' ', code: 'RC', managerEmail: 'lea' })).toEqual(['name', 'managerEmail']);
    });

    it('takes the two roles only, and a real address', async () => {
      expect(await errors(InviteMemberDto, { email: 'lea@example.org', role: 'member' })).toEqual([]);
      expect(await errors(InviteMemberDto, { email: 'lea@', role: 'owner' })).toEqual(['role', 'email']);
      expect(await errors(ChangeRoleDto, { role: 'admin' })).toEqual(['role']);
    });

    it('needs a token, and a boolean to copy a link', async () => {
      expect(await errors(InvitationTokenDto, {})).toEqual(['token']);
      expect(await errors(InvitationTokenDto, { token: 'x'.repeat(101) })).toEqual(['token']);
      expect(await errors(ResendInvitationDto, {})).toEqual([]);
      expect(await errors(ResendInvitationDto, { sendEmail: 'no' })).toEqual(['sendEmail']);
    });
  });
});
