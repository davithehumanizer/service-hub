import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Organization, TIMESTAMP } from './organization.entity';
import type { OrganizationRole } from './organization-member.entity';

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

/**
 * An email address asked to join an organization. Only the token's hash is
 * kept: the link itself is in the email, and in the answer to whoever sent it.
 */
@Entity('organization_invitations')
@Index('IDX_organization_invitations_organization', ['organizationId', 'status'])
export class OrganizationInvitation {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_organization_invitations',
  })
  id: string;

  @Column({ type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'organizationId',
    foreignKeyConstraintName: 'FK_organization_invitations_organization',
  })
  organization: Organization;

  /** Lower case: the account accepting must have this address. */
  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'varchar', length: 10 })
  role: OrganizationRole;

  /** SHA-256 of the token, in hex. */
  @Index('IDX_organization_invitations_token', { unique: true })
  @Column({ type: 'varchar', length: 64 })
  tokenHash: string;

  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status: InvitationStatus;

  @Column({ type: TIMESTAMP })
  expiresAt: Date;

  @Column({ type: 'int', nullable: true })
  invitedByUserId: number | null;

  @CreateDateColumn({ type: TIMESTAMP })
  createdAt: Date;

  @Column({ type: TIMESTAMP, nullable: true })
  resolvedAt: Date | null;
}
