import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When an account was last used, and when it was told it would be deleted for
 * not being used. The clock starts now for every account already used.
 */
export class TrackAccountActivity1797607184424 implements MigrationInterface {
  name = 'TrackAccountActivity1797607184424';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "inactivityWarnedAt" TIMESTAMP WITH TIME ZONE`,
    );
    // A Google or Facebook account is created unconfirmed: its sessions show it was used.
    await queryRunner.query(
      `UPDATE "users" u SET "lastActiveAt" = now()
        WHERE "lastActiveAt" IS NULL
          AND (u."isVerified" OR EXISTS (SELECT 1 FROM user_refresh_tokens t WHERE t.user_id = u.id))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "inactivityWarnedAt"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "lastActiveAt"`);
  }
}
