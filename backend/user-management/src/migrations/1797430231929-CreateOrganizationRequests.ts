import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Requests for an organization, which an administrator creates or refuses
 * (docs/device-tracking.md §4.3, §6.16). The partial unique indexes hold one
 * pending request per account, and one per code.
 */
export class CreateOrganizationRequests1797430231929
  implements MigrationInterface
{
  name = 'CreateOrganizationRequests1797430231929';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "organization_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" integer NOT NULL,
        "name" character varying(255) NOT NULL,
        "code" character varying(6) NOT NULL,
        "type" character varying(20) NOT NULL,
        "city" character varying(255) NOT NULL,
        "website" character varying(255),
        "vatNumber" character varying(50),
        "message" character varying(1000),
        "status" character varying(10) NOT NULL DEFAULT 'pending',
        "reason" character varying(1000),
        "decidedByUserId" integer,
        "decidedAt" TIMESTAMP WITH TIME ZONE,
        "organizationId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_organization_requests" PRIMARY KEY ("id"),
        CONSTRAINT "FK_organization_requests_user" FOREIGN KEY ("userId")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_organization_requests_organization" FOREIGN KEY ("organizationId")
          REFERENCES "organizations"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_organization_requests_pending_user" ON "organization_requests" ("userId") WHERE "status" = 'pending'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_organization_requests_pending_code" ON "organization_requests" ("code") WHERE "status" = 'pending'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "organization_requests"`);
  }
}
