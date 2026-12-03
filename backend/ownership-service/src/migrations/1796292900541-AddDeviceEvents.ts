import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A device's history (docs/device-tracking.md §4.2): its events and the
 * parts changed. Every device already there gets its `registered` event,
 * dated from its registration.
 */
export class AddDeviceEvents1796292900541 implements MigrationInterface {
  name = 'AddDeviceEvents1796292900541';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "device_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "ownershipId" uuid NOT NULL,
        "type" character varying NOT NULL,
        "occurredAt" date NOT NULL,
        "description" character varying(255),
        "notes" text,
        "cost" numeric(10,2),
        "durationMinutes" integer,
        "data" jsonb,
        "source" character varying NOT NULL,
        "authorUserId" integer NOT NULL,
        "authorOrganizationId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_device_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_device_events_ownership" FOREIGN KEY ("ownershipId")
          REFERENCES "ownerships"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_device_events_timeline" ON "device_events" ("ownershipId", "occurredAt", "createdAt")`,
    );
    await queryRunner.query(`
      CREATE TABLE "device_event_parts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "eventId" uuid NOT NULL,
        "name" character varying(255) NOT NULL,
        "partNumber" character varying(100),
        "condition" character varying,
        CONSTRAINT "PK_device_event_parts" PRIMARY KEY ("id"),
        CONSTRAINT "FK_device_event_parts_event" FOREIGN KEY ("eventId")
          REFERENCES "device_events"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_device_event_parts_event" ON "device_event_parts" ("eventId")`,
    );
    await queryRunner.query(`
      INSERT INTO "device_events"
        ("ownershipId", "type", "occurredAt", "source", "authorUserId", "createdAt", "updatedAt")
      SELECT "id", 'registered', ("createdAt" AT TIME ZONE 'UTC')::date, 'system',
             COALESCE("registeredByUserId", "userId"), "createdAt", "createdAt"
        FROM "ownerships"
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "device_event_parts"`);
    await queryRunner.query(`DROP TABLE "device_events"`);
  }
}
