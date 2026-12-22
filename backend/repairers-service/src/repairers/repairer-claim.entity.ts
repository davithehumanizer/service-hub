import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Repairer } from './repairer.entity';

/**
 * A link sent to the address on a repairer's page, for whoever holds it to
 * correct or remove it without an account. Only its hash is kept.
 */
@Entity('repairer_claims')
export class RepairerClaim {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('repairer_claims_repairer_idx')
  @Column({ type: 'uuid' })
  repairer_id: string;

  @ManyToOne(() => Repairer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'repairer_id', foreignKeyConstraintName: 'FK_repairer_claims_repairer' })
  repairer: Repairer;

  @Column({ type: 'varchar', length: 64, unique: true, select: false })
  token_hash: string;

  @Column({ type: 'timestamptz' })
  expires_at: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
