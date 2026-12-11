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

export type OrganizationRole = 'manager' | 'member';
export const ORGANIZATION_ROLES: OrganizationRole[] = ['manager', 'member'];

/** One organization per person in v1: the user is unique here. */
@Entity('organization_members')
export class OrganizationMember {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_organization_members',
  })
  id: string;

  @Index('IDX_organization_members_organization')
  @Column({ type: 'uuid' })
  organizationId: string;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'organizationId',
    foreignKeyConstraintName: 'FK_organization_members_organization',
  })
  organization: Organization;

  @Index('IDX_organization_members_user', { unique: true })
  @Column({ type: 'int' })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_organization_members_user',
  })
  user: User;

  @Column({ type: 'varchar', length: 10 })
  role: OrganizationRole;

  @CreateDateColumn({ type: TIMESTAMP })
  createdAt: Date;
}
