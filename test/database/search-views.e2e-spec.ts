import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { commonImportsArray } from '../utils/common-imports.e2e';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';

// Postgres 17+ creates and refreshes materialized views with the search_path set to
// pg_catalog, pg_temp, so a name without its schema in a view's runtime queries fails
// there and nowhere else. ViewRefresherService only logs a failed refresh.
describe('Search materialized views (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [...commonImportsArray],
    }).compile();

    app = moduleFixture.createNestApplication({ routeConflictPolicy });
    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  afterAll(async () => {
    await app.close();
  });

  // The statements ViewRefresherService runs.
  it.each([
    'REFRESH MATERIALIZED VIEW CONCURRENTLY project_search_index',
    'REFRESH MATERIALIZED VIEW CONCURRENTLY user_search_index',
    'REFRESH MATERIALIZED VIEW unique_words',
  ])('should run %s', async (statement) => {
    await conn.query(statement);
  });

  it('should hold the words of the seeded projects in unique_words', async () => {
    await conn.query('REFRESH MATERIALIZED VIEW unique_words');

    const rows: { word: string }[] = await conn.query(
      'SELECT word FROM unique_words',
    );

    expect(rows.length).toBeGreaterThan(0);
  });
});
