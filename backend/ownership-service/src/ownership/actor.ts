import { ForbiddenException } from '@nestjs/common';
import { FindOptionsWhere, IsNull } from 'typeorm';
import { Ownership } from './ownership.entity';

export type OrganizationRole = 'manager' | 'member';

/**
 * Who acts, as the gateway resolved it on this call (docs/device-tracking.md
 * §5): the user, and their organization when they are in one.
 */
export interface Actor {
  userId: number;
  organizationId?: string | null;
  /** Prefixes the codes of the devices the organization registers. */
  organizationCode?: string | null;
  orgRole?: OrganizationRole | null;
}

/** Where a device is registered, or listed. */
export type Space = 'personal' | 'organization';

// TypeORM leaves a null or undefined key out of `where`: without a holder,
// a query would match every device.
export const checked = (actor: Actor | undefined): Actor => {
  if (!actor || !Number.isInteger(actor.userId)) {
    throw new ForbiddenException('A tracked device belongs to a user');
  }
  return actor;
};

/** The devices this actor reaches: their own, and their organization's. */
export const heldBy = (actor: Actor): FindOptionsWhere<Ownership>[] => {
  const { userId, organizationId } = checked(actor);
  return [
    { userId, archivedAt: IsNull() },
    ...(organizationId ? [{ organizationId, archivedAt: IsNull() }] : []),
  ];
};

/** The holder of one of the actor's spaces. */
export const holderOf = (
  actor: Actor,
  space: Space = 'personal',
): { userId: number; organizationId: null } | { userId: null; organizationId: string } => {
  const { userId, organizationId } = checked(actor);
  if (space !== 'organization') return { userId, organizationId: null };
  if (!organizationId) throw new ForbiddenException('NOT_IN_AN_ORGANIZATION');
  return { userId: null, organizationId };
};

/**
 * Whether an entry was made by the space holding the device now. After a
 * transfer, another space's costs, notes, durations and PDFs stay its own.
 */
export const ofHoldingSpace = (
  device: Pick<Ownership, 'userId' | 'organizationId'>,
  entry: { authorUserId: number | null; authorOrganizationId: string | null },
): boolean =>
  device.organizationId
    ? entry.authorOrganizationId === device.organizationId
    : !entry.authorOrganizationId && entry.authorUserId === device.userId;

/**
 * Whether this actor may change an entry of a device: its author, or a
 * manager of the organization holding the device. An entry of a former
 * holder's space stays as it was.
 */
export const mayChange = (
  actor: Actor,
  device: Pick<Ownership, 'organizationId'>,
  entry: { authorUserId: number | null; authorOrganizationId: string | null },
): boolean => {
  const space = device.organizationId ?? null;
  if ((entry.authorOrganizationId ?? null) !== space) return false;
  if (entry.authorUserId === actor.userId) return true;
  return space !== null && space === actor.organizationId && actor.orgRole === 'manager';
};
