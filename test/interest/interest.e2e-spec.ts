import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { InterestE2EModule } from './interest.e2e.module';
import * as cookieParser from 'cookie-parser';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { Interest } from '../../src/interest/interest.entity';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';
import { resetThrottling } from '../utils/throttler.e2e';

describe('Interest Actions (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [InterestE2EModule],
    }).compile();

    app = moduleFixture.createNestApplication({ routeConflictPolicy });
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

  describe('create interest', () => {
    it('should ignore injected entities and fields', async () => {
      const name = `E2E interest ${Date.now()}`;
      const [{ id: user1Id }] = await conn.query(
        `SELECT id FROM "user" WHERE email = 'user1@example.com'`,
      );
      const usersBefore = await conn.query(
        `SELECT id, "systemRole", email, password
         FROM "user" WHERE id IN ($1, 2) ORDER BY id`,
        [user1Id],
      );
      const [{ name: projectName }] = await conn.query(
        'SELECT name FROM project WHERE id = 1',
      );
      const [interestBefore] = await conn.query(
        'SELECT name, verified FROM interest WHERE id = 1',
      );
      const userInterestLinks = await conn.query(
        'SELECT "userId" FROM user_interest WHERE "interestId" = 1',
      );
      const projectInterestLinks = await conn.query(
        'SELECT "projectId" FROM project_interest WHERE "interestId" = 1',
      );

      let createdInterestId: number | undefined;
      try {
        const login = await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user1@example.com', password: 'Password_1' });
        const cookie = login.header['set-cookie'][0];
        const res = await request(app.getHttpServer())
          .post('/interests')
          .set('Cookie', cookie)
          .send({
            name,
            id: 1,
            verified: true,
            users: [
              {
                id: user1Id,
                systemRole: 'super_admin',
                email: 'pwn@example.com',
              },
              { id: 2, password: 'x' },
            ],
            projects: [{ id: 1, name: 'hacked' }],
          });

        expect(res.status).toBe(201);
        const [createdInterest] = await conn.query(
          'SELECT id, verified FROM interest WHERE name = $1',
          [name],
        );
        createdInterestId = createdInterest.id;
        expect(createdInterestId).not.toBe(1);
        expect(createdInterest.verified).toBe(false);
        expect(
          await conn.query(
            'SELECT 1 FROM user_interest WHERE "interestId" = $1',
            [createdInterestId],
          ),
        ).toHaveLength(0);
        expect(
          await conn.query(
            'SELECT 1 FROM project_interest WHERE "interestId" = $1',
            [createdInterestId],
          ),
        ).toHaveLength(0);
        expect(
          await conn.query(
            `SELECT id, "systemRole", email, password
             FROM "user" WHERE id IN ($1, 2) ORDER BY id`,
            [user1Id],
          ),
        ).toEqual(usersBefore);
        expect(
          await conn.query('SELECT name FROM project WHERE id = 1'),
        ).toEqual([{ name: projectName }]);
        expect(
          await conn.query('SELECT name, verified FROM interest WHERE id = 1'),
        ).toEqual([interestBefore]);
      } finally {
        const [newInterest] = await conn.query(
          'SELECT id FROM interest WHERE name = $1',
          [name],
        );
        if (newInterest?.id !== undefined && newInterest.id !== 1) {
          await conn.query(
            'DELETE FROM project_interest WHERE "interestId" = $1',
            [newInterest.id],
          );
          await conn.query(
            'DELETE FROM user_interest WHERE "interestId" = $1',
            [newInterest.id],
          );
          await conn.query('DELETE FROM interest WHERE id = $1', [
            newInterest.id,
          ]);
        }
        await conn.query(
          `UPDATE interest SET name = $1, verified = $2 WHERE id = 1`,
          [interestBefore.name, interestBefore.verified],
        );
        await conn.query('UPDATE project SET name = $1 WHERE id = 1', [
          projectName,
        ]);
        for (const user of usersBefore) {
          await conn.query(
            `UPDATE "user"
             SET "systemRole" = $1, email = $2, password = $3
             WHERE id = $4`,
            [user.systemRole, user.email, user.password, user.id],
          );
        }
        await conn.query('DELETE FROM user_interest WHERE "interestId" = 1');
        for (const link of userInterestLinks) {
          await conn.query(
            'INSERT INTO user_interest ("userId", "interestId") VALUES ($1, 1)',
            [link.userId],
          );
        }
        await conn.query('DELETE FROM project_interest WHERE "interestId" = 1');
        for (const link of projectInterestLinks) {
          await conn.query(
            'INSERT INTO project_interest ("projectId", "interestId") VALUES ($1, 1)',
            [link.projectId],
          );
        }
      }
    });

    it('should reject names longer than 100 characters', async () => {
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user1@example.com', password: 'Password_1' });
      const name = 'x'.repeat(101);
      try {
        const res = await request(app.getHttpServer())
          .post('/interests')
          .set('Cookie', login.header['set-cookie'][0])
          .send({ name });

        expect(res.status).toBe(400);
        expect(
          await conn.getRepository(Interest).findOne({ where: { name } }),
        ).toBeNull();
      } finally {
        const [interest] = await conn.query(
          'SELECT id FROM interest WHERE name = $1',
          [name],
        );
        if (interest?.id !== undefined) {
          await conn.query(
            'DELETE FROM project_interest WHERE "interestId" = $1',
            [interest.id],
          );
          await conn.query(
            'DELETE FROM user_interest WHERE "interestId" = $1',
            [interest.id],
          );
          await conn.query('DELETE FROM interest WHERE id = $1', [interest.id]);
        }
      }
    });
  });
});
