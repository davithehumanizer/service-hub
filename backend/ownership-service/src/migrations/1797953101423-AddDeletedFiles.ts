import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The files whose attachment is gone, until the gateway has deleted them. A
 * trigger, as attachments mostly go by cascade: written with the deletion
 * itself, a file is never forgotten when what follows stops halfway.
 */
export class AddDeletedFiles1797953101423 implements MigrationInterface {
  name = 'AddDeletedFiles1797953101423';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "deleted_files" (
        "storageKey" character varying(255) NOT NULL,
        "deletedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_deleted_files" PRIMARY KEY ("storageKey")
      )`);
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION "note_deleted_attachment"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO "deleted_files" ("storageKey") VALUES (OLD."storageKey") ON CONFLICT DO NOTHING;
        RETURN NULL;
      END $$`);
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "device_attachments_deleted" ON "device_attachments"`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "device_attachments_deleted" AFTER DELETE ON "device_attachments"
         FOR EACH ROW EXECUTE FUNCTION "note_deleted_attachment"()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER "device_attachments_deleted" ON "device_attachments"`);
    await queryRunner.query(`DROP FUNCTION "note_deleted_attachment"()`);
    await queryRunner.query(`DROP TABLE "deleted_files"`);
  }
}
