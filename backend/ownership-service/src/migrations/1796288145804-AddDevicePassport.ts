import { randomInt } from 'crypto';
import { MigrationInterface, QueryRunner } from 'typeorm';

// Frozen here rather than imported: the service's generator may change, a
// migration that has run must not.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const personalCode = (): string => {
  let suffix = '';
  for (let i = 0; i < 6; i++) suffix += ALPHABET[randomInt(ALPHABET.length)];
  return `SH-${suffix}`;
};

/**
 * A personal device becomes a device passport (docs/device-tracking.md §4.1):
 * a code fixed for life, a holder that may be an organization, a status,
 * a serial number, and archiving in place of deletion.
 *
 * Every existing device is a person's, registered by that person, and gets
 * an `SH-` code drawn here. The purchase date becomes optional.
 */
export class AddDevicePassport1796288145804 implements MigrationInterface {
  name = 'AddDevicePassport1796288145804';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ownerships"
        ADD COLUMN IF NOT EXISTS "code" character varying(16),
        ADD COLUMN IF NOT EXISTS "organizationId" uuid,
        ADD COLUMN IF NOT EXISTS "serialNumber" character varying(100),
        ADD COLUMN IF NOT EXISTS "status" character varying NOT NULL DEFAULT 'in_use',
        ADD COLUMN IF NOT EXISTS "statusChangedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        ADD COLUMN IF NOT EXISTS "registeredByUserId" integer,
        ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP WITH TIME ZONE,
        ALTER COLUMN "userId" DROP NOT NULL,
        ALTER COLUMN "acquiredAt" DROP NOT NULL
    `);
    await queryRunner.query(
      `UPDATE "ownerships" SET "registeredByUserId" = "userId" WHERE "registeredByUserId" IS NULL`,
    );
    // A purchase date given or estimated is a day, at midnight. One with a
    // time of day was the registration's, set for want of a purchase date.
    await queryRunner.query(`
      UPDATE "ownerships"
         SET "createdAt" = "acquiredAt" AT TIME ZONE 'UTC',
             "statusChangedAt" = "acquiredAt" AT TIME ZONE 'UTC',
             "acquiredAt" = NULL
       WHERE "acquiredAt"::time <> '00:00'
    `);

    const missing: { id: string }[] = await queryRunner.query(
      `SELECT "id" FROM "ownerships" WHERE "code" IS NULL`,
    );
    const taken = new Set<string>(
      (
        (await queryRunner.query(
          `SELECT "code" FROM "ownerships" WHERE "code" IS NOT NULL`,
        )) as { code: string }[]
      ).map((r) => r.code),
    );
    const codes = missing.map(() => {
      let code: string;
      do code = personalCode();
      while (taken.has(code));
      taken.add(code);
      return code;
    });
    for (let i = 0; i < missing.length; i += 1000) {
      await queryRunner.query(
        `UPDATE "ownerships" o SET "code" = v.code
           FROM unnest($1::uuid[], $2::text[]) AS v(id, code)
          WHERE o."id" = v.id`,
        [
          missing.slice(i, i + 1000).map((r) => r.id),
          codes.slice(i, i + 1000),
        ],
      );
    }

    // The unique index is the uniqueness check: it fails on any duplicate.
    await queryRunner.query(
      `ALTER TABLE "ownerships" ALTER COLUMN "code" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ownerships_code" ON "ownerships" ("code")`,
    );
    await queryRunner.query(
      `ALTER TABLE "ownerships" DROP CONSTRAINT IF EXISTS "CHK_ownerships_one_holder"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ownerships" ADD CONSTRAINT "CHK_ownerships_one_holder" CHECK (("userId" IS NULL) <> ("organizationId" IS NULL))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Loses every code, and fails once an organization holds a device: that
    // row has no place in the former table.
    await queryRunner.query(
      `ALTER TABLE "ownerships" DROP CONSTRAINT IF EXISTS "CHK_ownerships_one_holder"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_ownerships_code"`);
    await queryRunner.query(
      `UPDATE "ownerships" SET "acquiredAt" = "createdAt" AT TIME ZONE 'UTC' WHERE "acquiredAt" IS NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "ownerships"
        ALTER COLUMN "acquiredAt" SET NOT NULL,
        ALTER COLUMN "userId" SET NOT NULL,
        DROP COLUMN IF EXISTS "archivedAt",
        DROP COLUMN IF EXISTS "createdAt",
        DROP COLUMN IF EXISTS "registeredByUserId",
        DROP COLUMN IF EXISTS "statusChangedAt",
        DROP COLUMN IF EXISTS "status",
        DROP COLUMN IF EXISTS "serialNumber",
        DROP COLUMN IF EXISTS "organizationId",
        DROP COLUMN IF EXISTS "code"
    `);
  }
}
