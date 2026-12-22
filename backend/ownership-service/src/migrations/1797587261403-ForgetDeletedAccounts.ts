import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What a deleted account wrote on a device it no longer holds stays, without
 * its name, and a transfer offered to its address without that address.
 */
export class ForgetDeletedAccounts1797587261403 implements MigrationInterface {
  name = 'ForgetDeletedAccounts1797587261403';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "device_events" ALTER COLUMN "authorUserId" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "device_attachments" ALTER COLUMN "uploadedByUserId" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "device_transfers" ALTER COLUMN "createdByUserId" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "device_transfers" ALTER COLUMN "toEmail" DROP NOT NULL`);
  }

  /** Fails while an anonymised row is left: there is no name to put back. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "device_transfers" ALTER COLUMN "toEmail" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "device_transfers" ALTER COLUMN "createdByUserId" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "device_attachments" ALTER COLUMN "uploadedByUserId" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "device_events" ALTER COLUMN "authorUserId" SET NOT NULL`);
  }
}
