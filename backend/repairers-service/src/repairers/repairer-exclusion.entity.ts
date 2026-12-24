import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * A business that asked to be removed from the directory, by the hashed keys
 * of `exclusionKeys`: no import or proposal brings it back.
 */
@Entity('repairer_exclusions')
export class RepairerExclusion {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  hash: string;

  /** 'owner': through the link sent to its address; 'admin': on its request. */
  @Column({ type: 'varchar', length: 16 })
  reason: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
