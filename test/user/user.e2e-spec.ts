import { INestApplication } from '@nestjs/common';
import { TestingModule, Test } from '@nestjs/testing';
import { UserE2EModule } from './user.e2e.module';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import {
  Enrollment,
  RequestState,
} from '../../src/enrollment/enrollment.entity';
import { Project } from '../../src/project/project.entity';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';
import { resetThrottling } from '../utils/throttler.e2e';

// User 8 has no enrollment in project 1 in the seed data
const userId = 8;
const projectId = 1;

describe('User Actions (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [UserE2EModule],
    }).compile();

    app = moduleFixture.createNestApplication({ routeConflictPolicy });
    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  afterEach(async () => {
    await resetThrottling(app);
    await conn.getRepository(Project).restore(projectId);
    await conn
      .getRepository(Enrollment)
      .delete({ project: { id: projectId }, user: { id: userId } });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('get users', () => {
    it('should return all users', async () => {
      await request(app.getHttpServer())
        .get('/users')
        .then((res) => {
          expect(res.status).toBe(200);
          expect(res.body.users).toHaveLength(20);
          expect(res.body.usersCount).toEqual(20);
          expect(res.body.users[0]).not.toHaveProperty('password');
        });
    });

    it("should not expose the users' emails", async () => {
      const res = await request(app.getHttpServer()).get('/users');

      expect(res.status).toBe(200);
      for (const user of res.body.users) {
        expect(user).toHaveProperty('firstName');
        expect(user).not.toHaveProperty('email');
      }
    });
  });
  describe('get one user', () => {
    it("should not expose the user's email", async () => {
      const res = await request(app.getHttpServer()).get(`/users/${userId}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('firstName');
      expect(res.body).not.toHaveProperty('email');
    });

    it.each(
      Object.values(RequestState).filter(
        (requestState) => requestState !== RequestState.Accepted,
      ),
    )(
      'should not list a %s enrollment among the user projects',
      async (requestState: RequestState) => {
        await conn.getRepository(Enrollment).insert({
          project: { id: projectId },
          user: { id: userId },
          requestState,
        });

        const res = await request(app.getHttpServer()).get(`/users/${userId}`);

        expect(res.status).toBe(200);
        expect(
          res.body.enrollments.map(
            (enrollment: { project: { id: number } }) => enrollment.project.id,
          ),
        ).not.toContain(projectId);
      },
    );

    it('should list an accepted enrollment among the user projects', async () => {
      await conn.getRepository(Enrollment).insert({
        project: { id: projectId },
        user: { id: userId },
        requestState: RequestState.Accepted,
      });

      const res = await request(app.getHttpServer()).get(`/users/${userId}`);

      expect(res.status).toBe(200);
      expect(
        res.body.enrollments.map(
          (enrollment: { project: { id: number } }) => enrollment.project.id,
        ),
      ).toContain(projectId);
    });

    it('should not add a summary to the user projects', async () => {
      await conn.getRepository(Enrollment).insert({
        project: { id: projectId },
        user: { id: userId },
        requestState: RequestState.Accepted,
      });

      const res = await request(app.getHttpServer()).get(`/users/${userId}`);

      expect(res.status).toBe(200);
      expect(res.body.enrollments.length).toBeGreaterThan(0);
      // The description isn't loaded here, so there's no summary to give
      for (const enrollment of res.body.enrollments) {
        expect(enrollment.project).not.toHaveProperty('summary');
      }
    });

    it('should not list a deleted project among the user projects', async () => {
      await conn.getRepository(Enrollment).insert({
        project: { id: projectId },
        user: { id: userId },
        requestState: RequestState.Accepted,
      });
      await conn.getRepository(Project).softDelete(projectId);

      const res = await request(app.getHttpServer()).get(`/users/${userId}`);

      expect(res.status).toBe(200);
      // The user may be a member of other projects
      for (const enrollment of res.body.enrollments) {
        expect(enrollment.project).toEqual(expect.any(Object));
        expect(enrollment.project.id).not.toBe(projectId);
      }
    });
  });

  describe('search users by a general text search', () => {
    it.each(['aldo ', ' juan', 'juan  rizzo', 'rizzo&', 'rizzo:', "rizzo'"])(
      'should search the words without failing (%p)',
      async (generalSearch) => {
        const res = await request(app.getHttpServer())
          .get('/users')
          .query({ generalSearch });

        expect(res.status).toBe(200);
      },
    );

    it('should search nothing when the term has no words', async () => {
      const all = await request(app.getHttpServer()).get('/users');
      const res = await request(app.getHttpServer())
        .get('/users')
        .query({ generalSearch: '!!!' });

      expect(res.status).toBe(200);
      expect(res.body.usersCount).toBe(all.body.usersCount);
      expect(res.body.usersCount).toBeGreaterThan(0);
    });

    it('should find the users that match its words', async () => {
      const res = await request(app.getHttpServer())
        .get('/users')
        .query({ generalSearch: 'juan  rizzo&' });

      expect(res.status).toBe(200);
      expect(res.body.users.map((u) => `${u.firstName} ${u.lastName}`)).toEqual(
        ['Juan Rizzo'],
      );
    });
  });

  describe('get users with pagination', () => {
    it('should return only five users when using limit', async () => {
      await request(app.getHttpServer())
        .get('/users?limit=5')
        .then((res) => {
          expect(res.status).toBe(200);
          expect(res.body.users).toHaveLength(5);
          expect(res.body.usersCount).toEqual(20);
          expect(res.body.users[0]).not.toHaveProperty('password');
        });
    });
  });
  describe('promote user to admin', () => {
    it('should return 401 unauthorized if current user is not SUPER_ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user3@example.com', password: 'Password_3' });
      const accessTokenCookie = res.header['set-cookie'][0];
      await request(app.getHttpServer())
        .post('/users/1/promote')
        .set('Cookie', accessTokenCookie)
        .then((res) => {
          expect(res.status).toBe(401);
          expect(res.body.message).toEqual('No autorizado');
        });
    });
  });
});
