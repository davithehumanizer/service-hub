import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A journey answered "not repaired" was credited the CO2e of a repair: the
 * gateway froze its category's figure whatever the outcome, and "My repairs"
 * added it to the user's total. Nothing was avoided, so the figure goes.
 */
export class ClearCo2OfUnrepairedJourneys1797009271446
  implements MigrationInterface
{
  name = 'ClearCo2OfUnrepairedJourneys1797009271446';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "repair_journeys" j
      SET "co2Avoided" = NULL,
          "co2ReferenceCategory" = NULL,
          "co2ReferenceProducts" = NULL
      FROM "repair_records" r
      WHERE r."id" = j."repairRecordId"
        AND r."repairStatus" = 'EndOfLife'
        AND j."co2Avoided" IS NOT NULL
    `);
  }

  public async down(): Promise<void> {
    // The figure was wrong: there is nothing to put back.
  }
}
