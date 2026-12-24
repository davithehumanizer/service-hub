import { MigrationInterface, QueryRunner } from 'typeorm';

/** The links that change an account's address, and that delete it. */
export class AddAccountSelfService1797586987022 implements MigrationInterface {
  name = 'AddAccountSelfService1797586987022';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "pendingEmail" character varying,
        ADD COLUMN IF NOT EXISTS "emailChangeToken" character varying,
        ADD COLUMN IF NOT EXISTS "emailChangeTokenExpiresAt" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS "deletionToken" character varying,
        ADD COLUMN IF NOT EXISTS "deletionTokenExpiresAt" TIMESTAMP WITH TIME ZONE
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN "pendingEmail",
        DROP COLUMN "emailChangeToken",
        DROP COLUMN "emailChangeTokenExpiresAt",
        DROP COLUMN "deletionToken",
        DROP COLUMN "deletionTokenExpiresAt"
    `);
  }
}
