import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lets an OAuth2 client act for an account (docs/demo-data.md, §10).
 * Small table, no rewrite. The existing clients keep a null date: when
 * they were created is not known.
 */
export class LinkOauthClientsToAccounts1797344312507 implements MigrationInterface {
  name = 'LinkOauthClientsToAccounts1797344312507';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE oauth_clients ADD COLUMN IF NOT EXISTS user_id integer`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_oauth_clients_user_id" ON oauth_clients (user_id)`,
    );
    await queryRunner.query(
      `ALTER TABLE oauth_clients ADD COLUMN IF NOT EXISTS created_at timestamptz`,
    );
    await queryRunner.query(
      `ALTER TABLE oauth_clients ALTER COLUMN created_at SET DEFAULT now()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_oauth_clients_user_id"`);
    await queryRunner.query(`ALTER TABLE oauth_clients DROP COLUMN IF EXISTS user_id`);
    await queryRunner.query(`ALTER TABLE oauth_clients DROP COLUMN IF EXISTS created_at`);
  }
}
