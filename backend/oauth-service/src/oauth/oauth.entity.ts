import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('oauth_clients')
export class OauthClient {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  client_id: string;

  @Column()
  client_secret: string;

  @Column('text', { array: true })
  scopes: string[]; //eg: "devices.read, user.write, user.read, devices.write, devices.delete"

  @Column('text', { array: true, nullable: true })
  redirect_uris: string[]; // Allowed redirect URIs for OAuth2 Authorization Code Flow

  /**
   * The account the client acts for: its tokens carry that account, and
   * what they create is the account's. One client per account at most;
   * null for a client acting for itself.
   */
  @Index('IDX_oauth_clients_user_id', { unique: true })
  @Column({ type: 'int', nullable: true })
  user_id: number | null;

  /** Null for the clients created before the column. */
  @CreateDateColumn({ type: 'timestamptz', nullable: true })
  created_at: Date | null;
}
