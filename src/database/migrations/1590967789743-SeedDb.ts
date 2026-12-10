import { MigrationInterface, QueryRunner } from 'typeorm';
import { Seed, seedOptions } from '../seed';

export class SeedDb1590967789743 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const seed = new Seed(queryRunner.connection);
    await seed.seedDbData(seedOptions(process.env.NODE_ENV));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const seed = new Seed(queryRunner.connection);
    await seed.removeSeedDbData();
  }
}
