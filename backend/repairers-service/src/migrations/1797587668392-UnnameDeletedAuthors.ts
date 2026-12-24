import { MigrationInterface, QueryRunner } from 'typeorm';

/** A change proposed by an account since deleted stays, without its name. */
export class UnnameDeletedAuthors1797587668392 implements MigrationInterface {
  name = 'UnnameDeletedAuthors1797587668392';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "repairer_revisions" ALTER COLUMN "created_by" DROP NOT NULL`);
  }

  /** Fails while an unnamed change is left: there is no name to put back. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "repairer_revisions" ALTER COLUMN "created_by" SET NOT NULL`);
  }
}
