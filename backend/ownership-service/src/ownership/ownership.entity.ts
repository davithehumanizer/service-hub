import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  Check,
  CreateDateColumn,
} from 'typeorm';
import { VisualCondition } from './enums/visual-condition.enum';
import { UsageIntensity } from './enums/usage-intensity.enum';
import { DeviceStatus } from './enums/device-status.enum';

/**
 * A physical device and its passport: of a device model, and of one of its
 * variants when known, held by a person or by an organization. An owner may
 * have two identical ones; the code tells them apart for life.
 */
@Entity('ownerships')
@Check(
  'CHK_ownerships_one_holder',
  `("userId" IS NULL) <> ("organizationId" IS NULL)`,
)
export class Ownership {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** `SH-7K3F9Q`: fixed for life, whoever holds the device later. */
  @Index('IDX_ownerships_code', { unique: true })
  @Column({ type: 'varchar', length: 16 })
  code: string;

  // Devices are listed by owner, which the unique (userId, deviceId) indexed.
  @Index()
  @Column({ type: 'int', nullable: true })
  userId: number | null;

  /** The holder when it is not a person; no organization exists yet. */
  @Column({ type: 'uuid', nullable: true })
  organizationId: string | null;

  @Column({ type: 'int', nullable: true })
  modelId: number | null;

  @Column({ type: 'int', nullable: true })
  deviceId: number | null; // La variante, quand elle est connue

  /** Tells two identical devices apart. */
  @Column({ type: 'varchar', nullable: true })
  nickname: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  serialNumber: string | null;

  /** The current state, which each repair journey updates. */
  @Column({ default: VisualCondition.Unknown, enum: VisualCondition })
  visualCondition: string;

  @Column({ default: UsageIntensity.Unknown, enum: UsageIntensity })
  usageIntensity: string;

  /** Null when unknown. */
  @Column({ type: 'timestamp', nullable: true })
  acquiredAt: Date | null;

  @Column({ type: 'varchar', default: DeviceStatus.InUse })
  status: string;

  /** Shows "for 6 days" without reading the history. */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  statusChangedAt: Date;

  @Column({ type: 'int', nullable: true })
  registeredByUserId: number | null;

  /** Its passport can be read without an account, at /p/<code>. */
  @Column({ type: 'boolean', default: false })
  passportPublic: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  /** Removed by its holder, history kept. */
  @Column({ type: 'timestamptz', nullable: true })
  archivedAt: Date | null;
}
