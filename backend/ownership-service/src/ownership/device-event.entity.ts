import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Ownership } from './ownership.entity';
import { DeviceEventPart } from './device-event-part.entity';

// numeric comes back from Postgres as a string.
const amount = {
  to: (value?: number | null) => value,
  from: (value?: string | null) => (value == null ? null : Number(value)),
};

/** An entry of a device's history (docs/device-tracking.md §4.2). */
@Entity('device_events')
@Index('IDX_device_events_timeline', ['ownershipId', 'occurredAt', 'createdAt'])
// One entry of each kind per repair journey, however often it is recorded.
@Index('UQ_device_events_journey', ['journeyId', 'type'], {
  unique: true,
  where: '"journeyId" IS NOT NULL',
})
export class DeviceEvent {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_device_events' })
  id: string;

  @Column({ type: 'uuid' })
  ownershipId: string;

  @ManyToOne(() => Ownership, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'ownershipId',
    foreignKeyConstraintName: 'FK_device_events_ownership',
  })
  ownership?: Ownership;

  @Column({ type: 'varchar' })
  type: string;

  /** A day, "2024-03-18": never later than tomorrow, UTC. */
  @Column({ type: 'date' })
  occurredAt: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** In euros. */
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
    transformer: amount,
  })
  cost: number | null;

  @Column({ type: 'int', nullable: true })
  durationMinutes: number | null;

  /** System entries: `{from, to}` for a status. A journey's: its issues, or its outcome. */
  @Column({ type: 'jsonb', nullable: true })
  data: Record<string, unknown> | null;

  /** The repair journey that wrote it (docs/device-tracking.md §6.15). */
  @Column({ type: 'uuid', nullable: true })
  journeyId: string | null;

  @Column({ type: 'varchar' })
  source: string;

  /** Null once its author's account is deleted. */
  @Column({ type: 'int', nullable: true })
  authorUserId: number | null;

  /** Set once: who sees the costs and notes after a transfer (lot 5). */
  @Column({ type: 'uuid', nullable: true })
  authorOrganizationId: string | null;

  @OneToMany(() => DeviceEventPart, (part) => part.event, { cascade: true })
  parts?: DeviceEventPart[];

  // The real time, not the transaction's: an event and the status change it
  // brings, saved together, keep their order.
  @CreateDateColumn({ type: 'timestamptz', default: () => 'clock_timestamp()' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
