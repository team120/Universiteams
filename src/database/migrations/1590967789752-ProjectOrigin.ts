import { MigrationInterface, QueryRunner } from 'typeorm';

// On a fresh database the seed migration synchronizes the schema from the
// entities, so these may already exist. Every step is idempotent.
// No data is changed: every existing project becomes a native one.
export class ProjectOrigin1590967789752 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "project"
        ADD COLUMN IF NOT EXISTS "origin" character varying NOT NULL DEFAULT 'native',
        ADD COLUMN IF NOT EXISTS "externalCode" character varying,
        ADD COLUMN IF NOT EXISTS "startDate" date,
        ADD COLUMN IF NOT EXISTS "director" character varying,
        ADD COLUMN IF NOT EXISTS "coDirector" character varying`);
    // Names stay unique among native projects only: the constraint on every
    // project's name becomes a partial index
    await queryRunner.query(`
      DO $$
      DECLARE name_constraint text;
      BEGIN
        FOR name_constraint IN
          SELECT con.conname FROM pg_constraint con
          WHERE con.conrelid = '"project"'::regclass AND con.contype = 'u'
            AND con.conkey = ARRAY[(
              SELECT attnum FROM pg_attribute
              WHERE attrelid = '"project"'::regclass AND attname = 'name'
            )]
        LOOP
          EXECUTE format('ALTER TABLE "project" DROP CONSTRAINT %I', name_constraint);
        END LOOP;
      END $$`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_project_native_name" ON "project" ("name") WHERE "origin" = 'native'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_project_scraped_external_code" ON "project" ("externalCode") WHERE "origin" = 'scraped'`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "project_source" (
        "id" SERIAL NOT NULL,
        "sourceId" character varying NOT NULL,
        "name" character varying NOT NULL,
        "url" character varying NOT NULL,
        "readOn" date NOT NULL,
        "position" integer NOT NULL DEFAULT 0,
        "projectId" integer NOT NULL,
        CONSTRAINT "PK_project_source" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_project_source_project_source" UNIQUE ("projectId", "sourceId"),
        CONSTRAINT "FK_project_source_project" FOREIGN KEY ("projectId")
          REFERENCES "project"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )`);
  }

  // Scraped projects are deleted, with the favorites users gave them: without "origin" they would be listed as
  // native ones, and their names may repeat
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "project_source"`);
    await queryRunner.query(
      `DELETE FROM "project_research_department" WHERE "projectId" IN (SELECT "id" FROM "project" WHERE "origin" = 'scraped')`,
    );
    await queryRunner.query(
      `DELETE FROM "favorite" WHERE "projectId" IN (SELECT "id" FROM "project" WHERE "origin" = 'scraped')`,
    );
    await queryRunner.query(`DELETE FROM "project" WHERE "origin" = 'scraped'`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_project_scraped_external_code"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_project_native_name"`);
    await queryRunner.query(
      `ALTER TABLE "project" ADD CONSTRAINT "UQ_project_name" UNIQUE ("name")`,
    );
    await queryRunner.query(`
      ALTER TABLE "project"
        DROP COLUMN IF EXISTS "coDirector",
        DROP COLUMN IF EXISTS "director",
        DROP COLUMN IF EXISTS "startDate",
        DROP COLUMN IF EXISTS "externalCode",
        DROP COLUMN IF EXISTS "origin"`);
  }
}
