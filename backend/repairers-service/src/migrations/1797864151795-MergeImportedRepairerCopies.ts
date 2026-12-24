import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Each run of an import added every repairer again: the same source and id,
 * at the same place, up to four times. One copy stays, chosen for what points
 * to it, then for the content most copies share; reports, changes and links
 * move to it. Copies more than about a kilometre away are other shops some
 * sources give the same id, and stay. A place with two waiting changes is
 * left as it is. Not reverted.
 *
 * The index lets each delete find its device types without reading the
 * whole table: seven minutes without it on half a million rows.
 */
export class MergeImportedRepairerCopies1797864151795 implements MigrationInterface {
  name = 'MergeImportedRepairerCopies1797864151795';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "repairer_devices_repairer_idx" ON "repairer_devices" ("repairer_id")`,
    );
    await queryRunner.query(`
      CREATE TEMP TABLE repairer_copies AS
      WITH content AS (
        SELECT r.repairer_id, r.source, r.repairer_import_id, r.latitude, r.longitude, r.ctid AS tid,
          count(*) OVER (PARTITION BY r.source, r.repairer_import_id, r.name, r.description,
            r.address, r.postal_code, r.city, r.country, r.email, r.phone, r.website,
            r.latitude, r.longitude, r.partner_type) AS same_content,
          EXISTS (SELECT 1 FROM repairer_revisions v
                   WHERE v.repairer_id = r.repairer_id AND v.status = 'applied') AS corrected,
          (EXISTS (SELECT 1 FROM repairer_revisions v WHERE v.repairer_id = r.repairer_id)
            OR EXISTS (SELECT 1 FROM repairer_reports p WHERE p.repairer_id = r.repairer_id)
            OR EXISTS (SELECT 1 FROM repairer_claims c WHERE c.repairer_id = r.repairer_id)) AS referenced
        FROM repairers r
        WHERE r.repairer_import_id IS NOT NULL AND r.repairer_import_id <> ''
      ),
      ranked AS (
        SELECT repairer_id, latitude, longitude,
          first_value(repairer_id) OVER w AS keeper_id,
          first_value(latitude) OVER w AS keeper_latitude,
          first_value(longitude) OVER w AS keeper_longitude
        FROM content
        WINDOW w AS (PARTITION BY source, repairer_import_id
                     ORDER BY corrected DESC, referenced DESC, same_content DESC, tid)
      )
      SELECT repairer_id AS copy_id, keeper_id FROM ranked
      WHERE repairer_id <> keeper_id
        AND ((latitude IS NULL AND keeper_latitude IS NULL)
          OR (abs(latitude - keeper_latitude) < 0.01 AND abs(longitude - keeper_longitude) < 0.01))`);
    // One waiting change per repairer: two would have to be merged by hand.
    await queryRunner.query(`
      DELETE FROM repairer_copies WHERE keeper_id IN (
        SELECT k.keeper_id
          FROM (SELECT keeper_id, keeper_id AS id FROM repairer_copies
                UNION SELECT keeper_id, copy_id FROM repairer_copies) k
          JOIN repairer_revisions v ON v.repairer_id = k.id AND v.status = 'pending'
         GROUP BY k.keeper_id HAVING count(*) > 1)`);
    for (const table of ['repairer_revisions', 'repairer_reports', 'repairer_claims']) {
      await queryRunner.query(
        `UPDATE "${table}" t SET repairer_id = c.keeper_id
           FROM repairer_copies c WHERE t.repairer_id = c.copy_id`,
      );
    }
    // Their device types go with them.
    await queryRunner.query(
      `DELETE FROM repairers r USING repairer_copies c WHERE r.repairer_id = c.copy_id`,
    );
    await queryRunner.query(`DROP TABLE repairer_copies`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The copies are gone, and nothing told them apart: only the index goes.
    await queryRunner.query(`DROP INDEX IF EXISTS "repairer_devices_repairer_idx"`);
  }
}
