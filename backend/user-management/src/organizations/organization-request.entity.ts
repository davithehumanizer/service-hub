import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from 'src/users/user.entity';
import { Organization, TIMESTAMP } from './organization.entity';

export const ORGANIZATION_TYPES = [
  'repair_workshop',
  'refurbisher',
  'reuse_shop',
  'other',
] as const;
export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];

export type RequestStatus = 'pending' | 'approved' | 'rejected';

/**
 * Someone asking for an organization, which an administrator creates or
 * refuses (docs/device-tracking.md §6.16). While it waits, it holds its code
 * against other requests, and its author can make no other.
 */
@Entity('organization_requests')
@Index('IDX_organization_requests_pending_user', ['userId'], {
  unique: true,
  where: `"status" = 'pending'`,
})
@Index('IDX_organization_requests_pending_code', ['code'], {
  unique: true,
  where: `"status" = 'pending'`,
})
export class OrganizationRequest {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_organization_requests',
  })
  id: string;

  @Column({ type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_organization_requests_user',
  })
  user: User;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 6 })
  code: string;

  @Column({ type: 'varchar', length: 20 })
  type: OrganizationType;

  @Column({ type: 'varchar', length: 255 })
  city: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  website: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  vatNumber: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  message: string | null;

  @Column({ type: 'varchar', length: 10, default: 'pending' })
  status: RequestStatus;

  /** Why it was refused, for its author. */
  @Column({ type: 'varchar', length: 1000, nullable: true })
  reason: string | null;

  @Column({ type: 'int', nullable: true })
  decidedByUserId: number | null;

  @Column({ type: TIMESTAMP, nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  organizationId: string | null;

  @ManyToOne(() => Organization, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'organizationId',
    foreignKeyConstraintName: 'FK_organization_requests_organization',
  })
  organization: Organization | null;

  @CreateDateColumn({ type: TIMESTAMP })
  createdAt: Date;
}
