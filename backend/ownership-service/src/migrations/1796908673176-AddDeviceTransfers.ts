import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Devices offered from one holder to another (docs/device-tracking.md §4.2,
 * §6.9). One pending transfer per device; only the token's hash is kept.
 */
export class AddDeviceTransfers1796908673176 implements MigrationInterface {
  name = 'AddDeviceTransfers1796908673176';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "device_transfers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "ownershipId" uuid NOT NULL,
        "fromUserId" integer,
        "fromOrganizationId" uuid,
        "toEmail" character varying(255) NOT NULL,
        "tokenHash" character(64) NOT NULL,
        "status" character varying NOT NULL DEFAULT 'pending',
        "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL,
        "createdByUserId" integer NOT NULL,
        "acceptedByUserId" integer,
        "acceptedIntoOrganizationId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "resolvedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_device_transfers" PRIMARY KEY ("id"),
        CONSTRAINT "FK_device_transfers_ownership" FOREIGN KEY ("ownershipId")
          REFERENCES "ownerships"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_device_transfers_pending" ON "device_transfers" ("ownershipId") WHERE "status" = 'pending'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_device_transfers_email" ON "device_transfers" ("toEmail", "status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "device_transfers"`);
  }
}
