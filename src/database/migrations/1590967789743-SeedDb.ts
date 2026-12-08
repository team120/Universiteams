import { MigrationInterface, QueryRunner } from 'typeorm';
import { Seed } from '../seed';

export class SeedDb1590967789743 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const seed = new Seed(queryRunner.connection);
    // The e2e tests count on the original projects only
    await seed.seedDbData({ extraProjects: process.env.NODE_ENV !== 'test' });
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const seed = new Seed(queryRunner.connection);
    await seed.removeSeedDbData();
  }
}
