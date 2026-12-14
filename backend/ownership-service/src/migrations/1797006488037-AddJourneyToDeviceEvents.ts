import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The repair journey that wrote an entry of a device's history
 * (docs/device-tracking.md §4.2, §6.15), and at most one entry of each kind
 * per journey.
 */
export class AddJourneyToDeviceEvents1797006488037 implements MigrationInterface {
  name = 'AddJourneyToDeviceEvents1797006488037';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "device_events" ADD "journeyId" uuid`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_device_events_journey" ON "device_events" ("journeyId", "type") WHERE "journeyId" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."UQ_device_events_journey"`);
    await queryRunner.query(`ALTER TABLE "device_events" DROP COLUMN "journeyId"`);
  }
}
