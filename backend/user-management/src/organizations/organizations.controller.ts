import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { OrganizationsService, TransferToSend } from './organizations.service';
import type { OrganizationRole } from './organization-member.entity';

// An HttpException thrown here would reach the gateway as "Internal server
// error": its message and its status are passed on instead.
export const rpc = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    throw new RpcException({
      message: (error as Error).message,
      status: (error as { status?: number }).status,
    });
  }
};

type InOrganization = { organizationId: string; userId: number };

/** Organizations over TCP, for the gateway's organizations and invitations routes. */
@Controller()
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @MessagePattern({ cmd: 'organization_membership' })
  membership(@Payload() { userId }: { userId: number }) {
    return rpc(() => this.organizations.membership(userId));
  }

  @MessagePattern({ cmd: 'organization_names' })
  names(@Payload() { ids }: { ids: string[] }) {
    return rpc(() => this.organizations.names(ids));
  }

  @MessagePattern({ cmd: 'organizations_list' })
  list() {
    return rpc(() => this.organizations.list());
  }

  @MessagePattern({ cmd: 'organization_create' })
  create(
    @Payload()
    data: {
      name: string;
      code: string;
      managerEmail: string;
      userId: number;
      locale?: string;
    },
  ) {
    return rpc(() =>
      this.organizations.create(data, data.userId, data.locale),
    );
  }

  @MessagePattern({ cmd: 'organization_rename' })
  rename(@Payload() { organizationId, name }: { organizationId: string; name: string }) {
    return rpc(() => this.organizations.rename(organizationId, name));
  }

  @MessagePattern({ cmd: 'organization_admin_invite' })
  adminInvite(
    @Payload() d: InOrganization & { email: string; locale?: string },
  ) {
    return rpc(() =>
      this.organizations.adminInvite(d.organizationId, d.email, d.userId, d.locale),
    );
  }

  @MessagePattern({ cmd: 'organization_members' })
  members(@Payload() d: InOrganization) {
    return rpc(() => this.organizations.memberList(d.organizationId, d.userId));
  }

  @MessagePattern({ cmd: 'organization_member_role' })
  changeRole(
    @Payload() d: InOrganization & { memberUserId: number; role: OrganizationRole },
  ) {
    return rpc(() =>
      this.organizations.changeRole(d.organizationId, d.userId, d.memberUserId, d.role),
    );
  }

  @MessagePattern({ cmd: 'organization_member_remove' })
  removeMember(@Payload() d: InOrganization & { memberUserId: number }) {
    return rpc(() =>
      this.organizations.removeMember(d.organizationId, d.userId, d.memberUserId),
    );
  }

  @MessagePattern({ cmd: 'organization_leave' })
  leave(@Payload() d: { userId: number }) {
    return rpc(() => this.organizations.leave(d.userId));
  }

  @MessagePattern({ cmd: 'organization_invite' })
  invite(
    @Payload()
    d: InOrganization & { email: string; role: OrganizationRole; locale?: string },
  ) {
    return rpc(() =>
      this.organizations.invite(d.organizationId, d.userId, d.email, d.role, d.locale),
    );
  }

  @MessagePattern({ cmd: 'organization_invitations' })
  invitations(@Payload() d: InOrganization) {
    return rpc(() => this.organizations.invitationList(d.organizationId, d.userId));
  }

  @MessagePattern({ cmd: 'organization_invitation_cancel' })
  cancel(@Payload() d: InOrganization & { invitationId: string }) {
    return rpc(() =>
      this.organizations.cancel(d.organizationId, d.userId, d.invitationId),
    );
  }

  @MessagePattern({ cmd: 'organization_invitation_resend' })
  resend(
    @Payload()
    d: InOrganization & { invitationId: string; locale?: string; sendEmail?: boolean },
  ) {
    return rpc(() =>
      this.organizations.resend(
        d.organizationId,
        d.userId,
        d.invitationId,
        d.locale,
        d.sendEmail ?? true,
      ),
    );
  }

  @MessagePattern({ cmd: 'invitation_lookup' })
  lookup(@Payload() { token, userId }: { token: string; userId: number }) {
    return rpc(() => this.organizations.lookup(token, userId));
  }

  @MessagePattern({ cmd: 'invitation_accept' })
  accept(@Payload() { token, userId }: { token: string; userId: number }) {
    return rpc(() => this.organizations.accept(token, userId));
  }

  @MessagePattern({ cmd: 'invitation_decline' })
  decline(@Payload() { token, userId }: { token: string; userId: number }) {
    return rpc(() => this.organizations.decline(token, userId));
  }

  /** A device transfer's email: the device module lives in ownership-service, its emails here. */
  @MessagePattern({ cmd: 'transfer_email' })
  transferEmail(@Payload() transfer: TransferToSend) {
    return rpc(() => this.organizations.sendTransfer(transfer));
  }
}
