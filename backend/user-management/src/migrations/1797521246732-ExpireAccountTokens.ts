import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Emailed account tokens are stored hashed, and expire. A pending reset link
 * stops working: asking for another takes a minute. A confirmation link still
 * waiting in a mailbox keeps working, for seven days from now: there is no way
 * to ask for another.
 */
export class ExpireAccountTokens1797521246732 implements MigrationInterface {
  name = 'ExpireAccountTokens1797521246732';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "confirmationTokenExpiresAt" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS "resetTokenExpiresAt" TIMESTAMP WITH TIME ZONE
    `);
    await queryRunner.query(
      `UPDATE "users" SET "resetToken" = NULL WHERE "resetToken" IS NOT NULL`,
    );
    await queryRunner.query(
      `UPDATE "users" SET "confirmationToken" = NULL WHERE "isVerified" AND "confirmationToken" IS NOT NULL`,
    );
    await queryRunner.query(`
      UPDATE "users"
      SET "confirmationToken" = encode(sha256(convert_to("confirmationToken", 'UTF8')), 'hex'),
          "confirmationTokenExpiresAt" = now() + interval '7 days'
      WHERE "confirmationToken" IS NOT NULL AND "confirmationTokenExpiresAt" IS NULL
    `);
  }

  /** A hash does not go back to its token: the links waiting stop working. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "users" SET "resetToken" = NULL, "confirmationToken" = NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "users"
        DROP COLUMN "confirmationTokenExpiresAt",
        DROP COLUMN "resetTokenExpiresAt"
    `);
  }
}
