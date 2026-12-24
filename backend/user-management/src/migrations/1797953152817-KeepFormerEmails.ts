import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The addresses an account had, until what the other services hold under them
 * has moved to its current one: a service that did not answer is asked again.
 */
export class KeepFormerEmails1797953152817 implements MigrationInterface {
  name = 'KeepFormerEmails1797953152817';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "formerEmails" text[]`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "formerEmails"`);
  }
}
