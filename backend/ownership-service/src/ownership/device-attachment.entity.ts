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
import { DeviceEvent } from './device-event.entity';

/**
 * A photo or a PDF of a device, or of one of its events. The file is the
 * gateway's, under the private folder; only its key is kept here
 * (docs/device-tracking.md §6.10).
 */
@Entity('device_attachments')
@Index('IDX_device_attachments_device', ['ownershipId', 'createdAt'])
export class DeviceAttachment {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_device_attachments',
  })
  id: string;

  @Column({ type: 'uuid' })
  ownershipId: string;

  @ManyToOne(() => Ownership, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'ownershipId',
    foreignKeyConstraintName: 'FK_device_attachments_ownership',
  })
  ownership?: Ownership;

  @Index('IDX_device_attachments_event')
  @Column({ type: 'uuid', nullable: true })
  eventId: string | null;

  @ManyToOne(() => DeviceEvent, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'eventId',
    foreignKeyConstraintName: 'FK_device_attachments_event',
  })
  event?: DeviceEvent | null;

  @Column({ type: 'varchar', length: 255 })
  storageKey: string;

  @Column({ type: 'varchar', length: 100 })
  mimeType: string;

  /** photo or document. */
  @Column({ type: 'varchar' })
  kind: string;

  @Column({ type: 'varchar', length: 255 })
  originalName: string;

  @Column({ type: 'integer' })
  sizeBytes: number;

  /** Null once its author's account is deleted. */
  @Column({ type: 'integer', nullable: true })
  uploadedByUserId: number | null;

  @Column({ type: 'uuid', nullable: true })
  authorOrganizationId: string | null;

  @CreateDateColumn({ type: 'timestamptz', default: () => 'clock_timestamp()' })
  createdAt: Date;
}
