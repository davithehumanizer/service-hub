import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A repairer may have two changes waiting: its author's, and the correction
 * sent by whoever holds its address. One index over both let either replace
 * the other unseen.
 */
export class KeepOwnerCorrectionsApart1797952365688 implements MigrationInterface {
  name = 'KeepOwnerCorrectionsApart1797952365688';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "repairer_revisions_one_pending_idx"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "repairer_revisions_one_pending_idx" ON "repairer_revisions" ("repairer_id", "from_owner") WHERE "status" = 'pending'`,
    );
  }

  /** Refused while a repairer has both waiting: review one of them first. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "repairer_revisions_one_pending_idx"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "repairer_revisions_one_pending_idx" ON "repairer_revisions" ("repairer_id") WHERE "status" = 'pending'`,
    );
  }
}
