import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A device's photos and PDFs (docs/device-tracking.md §4.2, §6.10). Only the
 * key of each file is kept: the files are the gateway's, under `private/`.
 */
export class AddDeviceAttachments1796316437778 implements MigrationInterface {
  name = 'AddDeviceAttachments1796316437778';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "device_attachments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "ownershipId" uuid NOT NULL,
        "eventId" uuid,
        "storageKey" character varying(255) NOT NULL,
        "mimeType" character varying(100) NOT NULL,
        "kind" character varying NOT NULL,
        "originalName" character varying(255) NOT NULL,
        "sizeBytes" integer NOT NULL,
        "uploadedByUserId" integer NOT NULL,
        "authorOrganizationId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "PK_device_attachments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_device_attachments_ownership" FOREIGN KEY ("ownershipId")
          REFERENCES "ownerships"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_device_attachments_event" FOREIGN KEY ("eventId")
          REFERENCES "device_events"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_device_attachments_device" ON "device_attachments" ("ownershipId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_device_attachments_event" ON "device_attachments" ("eventId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The files stay in private/tracking: only their keys were here.
    await queryRunner.query(`DROP TABLE "device_attachments"`);
  }
}
