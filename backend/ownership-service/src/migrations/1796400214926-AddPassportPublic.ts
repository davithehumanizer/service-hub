import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Whether a device's passport can be read without an account
 * (docs/device-tracking.md §4.1, §6.14): off for every device until its
 * holder turns it on.
 */
export class AddPassportPublic1796400214926 implements MigrationInterface {
  name = 'AddPassportPublic1796400214926';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ownerships" ADD "passportPublic" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ownerships" DROP COLUMN "passportPublic"`);
  }
}
