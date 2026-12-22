import { Role } from 'src/roles/role.entity';
import { UserProfile } from 'src/user-profile/user-profile.entity';
import { RepairerProfile } from 'src/repairer-profile/repairer-profile.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
  ManyToOne,
} from 'typeorm';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  email: string;

  // The three secrets are read only where they are asked for by name.
  @Column({ select: false })
  password: string;

  @ManyToOne(() => Role, { eager: true })
  role: Role;

  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
  })
  created_at: Date;

  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamp',
    nullable: true,
  })
  updated_at: Date;

  @Column({ default: false })
  isVerified: boolean;

  /** SHA-256 of the token emailed, never the token itself. */
  @Column({ nullable: true, type: 'varchar', select: false })
  confirmationToken?: string | null;

  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz',
    nullable: true,
    select: false,
  })
  confirmationTokenExpiresAt?: Date | null;

  /** SHA-256 of the token emailed, never the token itself. */
  @Column({ nullable: true, type: 'varchar', select: false })
  resetToken?: string | null;

  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz',
    nullable: true,
    select: false,
  })
  resetTokenExpiresAt?: Date | null;

  @OneToOne(() => UserProfile, (profile) => profile.user, { cascade: true })
  @JoinColumn({ name: 'profile_id' })
  profile: UserProfile;

  @OneToOne(() => RepairerProfile, (rp) => rp.user, {
    nullable: true,
    eager: false,
  })
  repairerProfile?: RepairerProfile;
}
