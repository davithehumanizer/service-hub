import { MigrationInterface, QueryRunner } from 'typeorm';

/** When an account's sessions were ended: a token issued before is refused. */
export class EndAccountSessions1797601453965 implements MigrationInterface {
  name = 'EndAccountSessions1797601453965';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sessionsEndedAt" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "sessionsEndedAt"`);
  }
}
