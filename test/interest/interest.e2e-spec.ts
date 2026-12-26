import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { InterestE2EModule } from './interest.e2e.module';
import * as cookieParser from 'cookie-parser';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { resetThrottling } from '../utils/throttler.e2e';

describe('Interest Actions (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [InterestE2EModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  afterEach(async () => {
    await resetThrottling(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('get interests', () => {
    it('should return all interests', async () => {
      await request(app.getHttpServer())
        .get('/interests')
        .then((res) => {
          expect(res.status).toBe(200);
          expect(res.body).toHaveLength(19);
          expect(res.body[0]).toHaveProperty('name');
        });
    });
  });

  describe('delete interest', () => {
    it('should delete an interest used by a project and a user', async () => {
      const [{ systemRole }] = await conn.query(
        `SELECT "systemRole" FROM "user" WHERE id = 2`,
      );
      let interestId: number | undefined;
      try {
        await conn.query(
          `UPDATE "user" SET "systemRole" = 'admin' WHERE id = 2`,
        );
        const login = await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user2@example.com', password: 'Password_2' });
        const cookie = login.header['set-cookie'][0];
        [{ id: interestId }] = await conn.query(
          `INSERT INTO interest (name) VALUES ('Interes a borrar e2e') RETURNING id`,
        );
        await conn.query(
          'INSERT INTO project_interest ("projectId", "interestId") VALUES (1, $1)',
          [interestId],
        );
        await conn.query(
          'INSERT INTO user_interest ("userId", "interestId") VALUES (1, $1)',
          [interestId],
        );

        const res = await request(app.getHttpServer())
          .delete(`/interests/${interestId}`)
          .set('Cookie', cookie);

        expect(res.status).toBe(200);
        const remaining = await conn.query(
          'SELECT 1 FROM interest WHERE id = $1',
          [interestId],
        );
        expect(remaining).toHaveLength(0);
      } finally {
        if (interestId !== undefined) {
          await conn.query(
            'DELETE FROM project_interest WHERE "interestId" = $1',
            [interestId],
          );
          await conn.query(
            'DELETE FROM user_interest WHERE "interestId" = $1',
            [interestId],
          );
          await conn.query('DELETE FROM interest WHERE id = $1', [interestId]);
        }
        await conn.query(`UPDATE "user" SET "systemRole" = $1 WHERE id = 2`, [
          systemRole,
        ]);
      }
    });
  });
});
