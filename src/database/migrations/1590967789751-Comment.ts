import { MigrationInterface, QueryRunner } from 'typeorm';

// On a fresh database the seed migration synchronizes the schema from the
// entities, so the table may already exist. Every step is idempotent. The
// constraint and index names are the ones TypeORM generates for the entity.
export class Comment1590967789751 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "comment" ("id" SERIAL NOT NULL, "creationDate" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "body" text NOT NULL, "postId" integer NOT NULL, "authorId" integer NOT NULL, CONSTRAINT "PK_0b0e4bbc8415ec426f87f3a88e2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_0d420c224fe81e7e80443f3859" ON "comment" ("postId", "creationDate")`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_94a85bb16d24033a2afdd5df060'
        ) THEN
          ALTER TABLE "comment" ADD CONSTRAINT "FK_94a85bb16d24033a2afdd5df060"
            FOREIGN KEY ("postId") REFERENCES "post"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION;
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_276779da446413a0d79598d4fbd'
        ) THEN
          ALTER TABLE "comment" ADD CONSTRAINT "FK_276779da446413a0d79598d4fbd"
            FOREIGN KEY ("authorId") REFERENCES "user"("id")
            ON DELETE NO ACTION ON UPDATE NO ACTION;
        END IF;
      END $$`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "comment"`);
  }
}
