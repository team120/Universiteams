import { MigrationInterface, QueryRunner } from 'typeorm';

// On a fresh database the seed migration synchronizes the schema from the
// entities, so the table may already exist.
export class RevokedSession1590967789749 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "revoked_session" ("sessionId" uuid NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_e1cd4a4f81504def531cf0de534" PRIMARY KEY ("sessionId"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "revoked_session"`);
  }
}
