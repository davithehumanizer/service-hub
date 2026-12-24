import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Ownership } from './ownership.entity';

export enum TransferStatus {
  Pending = 'pending',
  Accepted = 'accepted',
  Declined = 'declined',
  Cancelled = 'cancelled',
}

/**
 * A device offered by its holder to whoever has an e-mail address, until
 * they accept or decline it (docs/device-tracking.md §4.2, §6.9). Expiry is
 * read from `expiresAt`, never stored as a status.
 */
@Entity('device_transfers')
@Index('IDX_device_transfers_pending', ['ownershipId'], {
  unique: true,
  where: `"status" = 'pending'`,
})
@Index('IDX_device_transfers_email', ['toEmail', 'status'])
export class DeviceTransfer {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_device_transfers',
  })
  id: string;

  @Column({ type: 'uuid' })
  ownershipId: string;

  @ManyToOne(() => Ownership, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'ownershipId',
    foreignKeyConstraintName: 'FK_device_transfers_ownership',
  })
  ownership?: Ownership;

  @Column({ type: 'int', nullable: true })
  fromUserId: number | null;

  @Column({ type: 'uuid', nullable: true })
  fromOrganizationId: string | null;

  /** Lower case; null once that account is deleted. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  toEmail: string | null;

  /** SHA-256 of the e-mailed token, which is never stored. */
  @Column({ type: 'char', length: 64, select: false })
  tokenHash: string;

  @Column({ type: 'varchar', default: TransferStatus.Pending })
  status: string;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'int', nullable: true })
  createdByUserId: number | null;

  @Column({ type: 'int', nullable: true })
  acceptedByUserId: number | null;

  @Column({ type: 'uuid', nullable: true })
  acceptedIntoOrganizationId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;
}
