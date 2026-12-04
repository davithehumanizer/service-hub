import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { callService, User, userOf } from 'src/tracking/tracking-rpc';

export const ORGANIZATION_ROLES = ['manager', 'member'] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

/** The organization a user belongs to, as user-management gives it. */
export interface Membership {
  organizationId: string;
  code: string;
  name: string;
  role: OrganizationRole;
}

/** Who acts, as ownership-service filters on it (docs/device-tracking.md §5). */
export interface Actor {
  userId: number;
  organizationId: string | null;
  organizationCode: string | null;
  orgRole: OrganizationRole | null;
}

/**
 * Asked on every call rather than read from the token: a member removed a
 * minute ago no longer reaches the organization's devices.
 */
@Injectable()
export class ActorResolver {
  private readonly logger = new Logger(ActorResolver.name);

  constructor(@Inject('USER_SERVICE') private readonly users: ClientProxy) {}

  membership(userId: number): Promise<Membership | null> {
    return callService(this.logger, this.users, 'organization_membership', {
      userId,
    });
  }

  async of(req: User): Promise<Actor> {
    const userId = userOf(req);
    const membership = await this.membership(userId);
    return {
      userId,
      organizationId: membership?.organizationId ?? null,
      organizationCode: membership?.code ?? null,
      orgRole: membership?.role ?? null,
    };
  }
}
