import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { InstitutionE2EModule } from './institution.e2e.module';
import * as request from 'supertest';
import { institutions } from './institution.snapshot';
import { DataSource } from 'typeorm';

// The API doesn't order institutions or their relations, so compare by id
const sortById = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value
      .map(sortById)
      .sort(
        (a: { id?: number }, b: { id?: number }) => (a.id ?? 0) - (b.id ?? 0),
      );
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, sortById(item)]),
    );
  }
  return value;
};

describe('Institution Actions (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [InstitutionE2EModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('get institutions with relations', () => {
    it('should return all institutions with related entities', async () => {
      await request(app.getHttpServer())
        .get(
          '/institutions?relations=facilities&relations=facilities.researchDepartments',
        )
        .then((res) => {
          expect(res.status).toBe(200);
          expect(res.body).toHaveLength(2);
          expect(sortById(res.body)).toEqual(sortById(institutions));
        });
    });
  });
});
