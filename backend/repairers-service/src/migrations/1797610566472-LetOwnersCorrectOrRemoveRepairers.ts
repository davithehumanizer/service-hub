import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Whoever holds the address on a repairer's page can correct or remove it
 * through a link sent there; a removed one is kept out of every import.
 */
export class LetOwnersCorrectOrRemoveRepairers1797610566472 implements MigrationInterface {
  name = 'LetOwnersCorrectOrRemoveRepairers1797610566472';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "repairer_exclusions" (
        "hash" character varying(64) NOT NULL,
        "reason" character varying(16) NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_repairer_exclusions" PRIMARY KEY ("hash")
      )`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "repairer_claims" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "repairer_id" uuid NOT NULL,
        "token_hash" character varying(64) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_repairer_claims" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_repairer_claims_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "FK_repairer_claims_repairer" FOREIGN KEY ("repairer_id")
          REFERENCES "repairers"("repairer_id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "repairer_claims_repairer_idx" ON "repairer_claims" ("repairer_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "repairer_revisions" ADD COLUMN IF NOT EXISTS "from_owner" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "repairer_revisions" DROP COLUMN "from_owner"`);
    await queryRunner.query(`DROP TABLE "repairer_claims"`);
    await queryRunner.query(`DROP TABLE "repairer_exclusions"`);
  }
}
