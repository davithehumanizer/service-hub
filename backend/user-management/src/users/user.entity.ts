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

  /** The address asked for, until its owner follows the link sent there. */
  @Column({ nullable: true, type: 'varchar', select: false })
  pendingEmail?: string | null;

  /** SHA-256 of the token emailed to `pendingEmail`. */
  @Column({ nullable: true, type: 'varchar', select: false })
  emailChangeToken?: string | null;

  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz',
    nullable: true,
    select: false,
  })
  emailChangeTokenExpiresAt?: Date | null;

  /** SHA-256 of the token that confirms the account's deletion. */
  @Column({ nullable: true, type: 'varchar', select: false })
  deletionToken?: string | null;

  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz',
    nullable: true,
    select: false,
  })
  deletionTokenExpiresAt?: Date | null;

  /** A token issued before this instant is refused by the gateway. */
  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz',
    nullable: true,
    select: false,
  })
  sessionsEndedAt?: Date | null;

  /** Addresses it had, while what was sent to them has not all moved. */
  @Column('text', { array: true, nullable: true, select: false })
  formerEmails?: string[] | null;

  /** Last sign-in or use, to the day; null for an account never used. */
  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz',
    nullable: true,
    select: false,
  })
  lastActiveAt?: Date | null;

  /** When it was told it would be deleted for not being used. */
  @Column({
    type: process.env.NODE_ENV === 'test' ? 'datetime' : 'timestamptz',
    nullable: true,
    select: false,
  })
  inactivityWarnedAt?: Date | null;

  @OneToOne(() => UserProfile, (profile) => profile.user, { cascade: true })
  @JoinColumn({ name: 'profile_id' })
  profile: UserProfile;

  @OneToOne(() => RepairerProfile, (rp) => rp.user, {
    nullable: true,
    eager: false,
  })
  repairerProfile?: RepairerProfile;
}
