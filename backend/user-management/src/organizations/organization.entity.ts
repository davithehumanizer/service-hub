import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

// SQLite, which the e2e tests run on, has no timestamptz.
export const TIMESTAMP =
  process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz';

/**
 * A workshop, a refurbishing centre or a reuse shop: its members track its
 * devices together (docs/device-tracking.md §6.8). Its code prefixes the
 * codes of the devices it registers.
 */
@Entity('organizations')
export class Organization {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_organizations',
  })
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  /** `VITES` in `VITES-7K3F9Q`; `SH` is a person's. */
  @Index('IDX_organizations_code', { unique: true })
  @Column({ type: 'varchar', length: 6 })
  code: string;

  @CreateDateColumn({ type: TIMESTAMP })
  createdAt: Date;
}
