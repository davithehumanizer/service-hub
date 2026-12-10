import { NotFoundException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { OrganizationsController } from '../organizations.controller';

describe('OrganizationsController', () => {
  const service = {
    membership: jest.fn(async () => null),
    names: jest.fn(async () => ({})),
    list: jest.fn(async () => []),
    create: jest.fn(async () => ({})),
    rename: jest.fn(async () => ({})),
    adminInvite: jest.fn(async () => ({})),
    memberList: jest.fn(async () => []),
    changeRole: jest.fn(async () => ({ success: true })),
    removeMember: jest.fn(async () => ({ success: true })),
    invite: jest.fn(async () => ({})),
    invitationList: jest.fn(async () => []),
    cancel: jest.fn(async () => ({ success: true })),
    resend: jest.fn(async () => ({})),
    lookup: jest.fn(async () => ({})),
    accept: jest.fn(async () => ({})),
    decline: jest.fn(async () => ({ success: true })),
    sendTransfer: jest.fn(async () => ({ emailSent: true, link: 'l' })),
  };
  const controller = new OrganizationsController(service as never);
  const inOrg = { organizationId: 'org-1', userId: 7 };

  it('passes each command to the service', async () => {
    await controller.membership({ userId: 7 });
    await controller.names({ ids: ['org-1'] });
    await controller.list();
    await controller.create({ name: 'A', code: 'AB', managerEmail: 'a@b.c', userId: 1, locale: 'fr' });
    await controller.rename({ organizationId: 'org-1', name: 'B' });
    await controller.adminInvite({ ...inOrg, email: 'a@b.c', locale: 'de' });
    await controller.members(inOrg);
    await controller.changeRole({ ...inOrg, memberUserId: 8, role: 'member' });
    await controller.removeMember({ ...inOrg, memberUserId: 8 });
    await controller.invite({ ...inOrg, email: 'a@b.c', role: 'member', locale: 'nl' });
    await controller.invitations(inOrg);
    await controller.cancel({ ...inOrg, invitationId: 'i' });
    await controller.resend({ ...inOrg, invitationId: 'i' });
    await controller.resend({ ...inOrg, invitationId: 'i', sendEmail: false });
    await controller.lookup({ token: 't', userId: 7 });
    await controller.accept({ token: 't', userId: 7 });
    await controller.decline({ token: 't', userId: 7 });
    const transfer = { token: 't', toEmail: 'a@b.c', device: null, code: 'SH-1', fromUserId: 7, fromOrganizationId: null };
    await controller.transferEmail(transfer);

    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'AB' }),
      1,
      'fr',
    );
    expect(service.names).toHaveBeenCalledWith(['org-1']);
    expect(service.changeRole).toHaveBeenCalledWith('org-1', 7, 8, 'member');
    expect(service.resend).toHaveBeenNthCalledWith(1, 'org-1', 7, 'i', undefined, true);
    expect(service.resend).toHaveBeenNthCalledWith(2, 'org-1', 7, 'i', undefined, false);
    expect(service.accept).toHaveBeenCalledWith('t', 7);
    expect(service.sendTransfer).toHaveBeenCalledWith(transfer);
  });

  it('passes a failure on with its message and status', async () => {
    service.lookup.mockRejectedValueOnce(new NotFoundException('INVITATION_NOT_FOUND'));
    const failure = await controller.lookup({ token: 't', userId: 7 }).catch((e) => e);
    expect(failure).toBeInstanceOf(RpcException);
    expect((failure as RpcException).getError()).toEqual({
      message: 'INVITATION_NOT_FOUND',
      status: 404,
    });
  });
});
