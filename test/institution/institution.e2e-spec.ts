import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import { InstitutionE2EModule } from './institution.e2e.module';
import * as request from 'supertest';
import { institutions } from './institution.snapshot';
import { DataSource } from 'typeorm';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';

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
  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [InstitutionE2EModule],
    }).compile();

    app = moduleFixture.createNestApplication({ routeConflictPolicy });
    app.use(cookieParser());
    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  afterAll(async () => {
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

    it('should load parent relations for a single nested path', async () => {
      const res = await request(app.getHttpServer()).get(
        '/institutions?relations=facilities.researchDepartments',
      );
      expect(res.status).toBe(200);
      expect(sortById(res.body)).toEqual(sortById(institutions));
    });

    it('should omit relations when not requested', async () => {
      const res = await request(app.getHttpServer()).get('/institutions');
      expect(res.status).toBe(200);
      expect(res.body).toHaveLength(2);
      for (const institution of res.body) {
        expect(institution).not.toHaveProperty('facilities');
      }
    });

    it('should reject unknown relation paths', async () => {
      const res = await request(app.getHttpServer()).get(
        '/institutions?relations=facilities.unknown',
      );
      expect(res.status).toBe(400);
    });
  });

  it('should ignore nested facilities on create and update', async () => {
    const [{ systemRole }] = await conn.query(
      `SELECT "systemRole" FROM "user" WHERE id = 2`,
    );
    const name = `E2E nested institution ${Date.now()}`;
    const updatedName = `E2E updated institution ${Date.now()}`;
    const facilityName = `hacked-fac-${Date.now()}`;
    const updateFacilityName = `hacked-fac-update-${Date.now()}`;
    let institutionId: number | undefined;

    try {
      await conn.query(`UPDATE "user" SET "systemRole" = 'admin' WHERE id = 2`);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user2@example.com', password: 'Password_2' });
      const cookie = login.header['set-cookie'][0];

      const createResponse = await request(app.getHttpServer())
        .post('/institutions')
        .set('Cookie', cookie)
        .send({
          name,
          abbreviation: 'E2E',
          facilities: [
            {
              name: facilityName,
              abbreviation: 'H',
              researchDepartments: [{ name: 'hacked-department' }],
            },
          ],
        });

      expect(createResponse.status).toBe(201);
      const [createdInstitution] = await conn.query(
        'SELECT id FROM institution WHERE name = $1',
        [name],
      );
      institutionId = createdInstitution.id;
      expect(
        await conn.query('SELECT id FROM facility WHERE name = $1', [
          facilityName,
        ]),
      ).toHaveLength(0);

      const updateResponse = await request(app.getHttpServer())
        .put(`/institutions/${institutionId}`)
        .set('Cookie', cookie)
        .send({
          name: updatedName,
          abbreviation: 'UPDATED',
          facilities: [
            {
              name: updateFacilityName,
              abbreviation: 'H',
            },
          ],
        });

      expect(updateResponse.status).toBe(200);
      expect(
        await conn.query('SELECT id FROM facility WHERE name = $1', [
          updateFacilityName,
        ]),
      ).toHaveLength(0);

      const missingName = await request(app.getHttpServer())
        .put(`/institutions/${institutionId}`)
        .set('Cookie', cookie)
        .send({ abbreviation: 'UPDATED' });
      expect(missingName.status).toBe(400);
      expect(missingName.body.message).toBe(
        'Ya existe una institución con ese nombre',
      );
    } finally {
      await conn.query('DELETE FROM research_department WHERE name = $1', [
        'hacked-department',
      ]);
      await conn.query('DELETE FROM facility WHERE name = $1 OR name = $2', [
        facilityName,
        updateFacilityName,
      ]);
      if (institutionId !== undefined) {
        await conn.query('DELETE FROM institution WHERE id = $1', [
          institutionId,
        ]);
      } else {
        await conn.query('DELETE FROM institution WHERE name = $1', [name]);
      }
      await conn.query(`UPDATE "user" SET "systemRole" = $1 WHERE id = 2`, [
        systemRole,
      ]);
    }
  });
});
