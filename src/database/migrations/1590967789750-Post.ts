import { MigrationInterface, QueryRunner } from 'typeorm';

// On a fresh database the seed migration synchronizes the schema from the
// entities, so the table may already exist. Every step is idempotent. The
// constraint and index names are the ones TypeORM generates for the entity.
export class Post1590967789750 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "post" ("id" SERIAL NOT NULL, "creationDate" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "body" text NOT NULL, "projectId" integer NOT NULL, "authorId" integer NOT NULL, CONSTRAINT "PK_be5fda3aac270b134ff9c21cdee" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_4ae73b67ac73740c535ba49c24" ON "post" ("projectId", "creationDate")`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_41e0a92623e335d89a70f272c39'
        ) THEN
          ALTER TABLE "post" ADD CONSTRAINT "FK_41e0a92623e335d89a70f272c39"
            FOREIGN KEY ("projectId") REFERENCES "project"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION;
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_c6fb082a3114f35d0cc27c518e0'
        ) THEN
          ALTER TABLE "post" ADD CONSTRAINT "FK_c6fb082a3114f35d0cc27c518e0"
            FOREIGN KEY ("authorId") REFERENCES "user"("id")
            ON DELETE NO ACTION ON UPDATE NO ACTION;
        END IF;
      END $$`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "post"`);
  }
}
