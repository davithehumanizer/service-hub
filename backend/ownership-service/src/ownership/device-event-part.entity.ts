import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { DeviceEvent } from './device-event.entity';

/** A part changed during an event. */
@Entity('device_event_parts')
export class DeviceEventPart {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_device_event_parts',
  })
  id: string;

  @Index('IDX_device_event_parts_event')
  @Column({ type: 'uuid' })
  eventId: string;

  @ManyToOne(() => DeviceEvent, (event) => event.parts, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'eventId',
    foreignKeyConstraintName: 'FK_device_event_parts_event',
  })
  event?: DeviceEvent;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  partNumber: string | null;

  /** new, reused or refurbished. */
  @Column({ type: 'varchar', nullable: true })
  condition: string | null;
}
