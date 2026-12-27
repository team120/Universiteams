import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Seed, seedOptions } from '../../src/database/seed';
import { Institution } from '../../src/institution/institution.entity';
import { projectSummary } from '../../src/project/project.summary';
import { Project } from '../../src/project/project.entity';
import { commonImportsArray } from '../utils/common-imports.e2e';
import { DataSource } from 'typeorm';
import {
  Enrollment,
  ProjectRole,
  RequestState,
} from '../../src/enrollment/enrollment.entity';
import { Favorite } from '../../src/favorite/favorite.entity';
import { User } from '../../src/user/user.entity';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';

describe('seed removeSeedDbData e2e', () => {
  let app: INestApplication;
  let conn: DataSource;
  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [...commonImportsArray],
    }).compile();

    app = moduleFixture.createNestApplication({ routeConflictPolicy });
    await app.init();

    conn = app.get(DataSource);
  });

  afterEach(async () => {
    const seed = new Seed(conn);

    // Restore what the SeedDb migration seeded, which the other suites log in to
    await seed.removeSeedDbData();
    await seed.seedDbData(seedOptions(process.env.NODE_ENV));
  });

  afterAll(async () => {
    await app.close();
  });

  it('should erase every element introduced by seedDbData()', async () => {
    const seed = new Seed(conn);

    await seed.removeSeedDbData();

    expect(await conn.getRepository(Project).count()).toBe(0);
    expect(await conn.getRepository(Institution).count()).toBe(0);
  });

  describe('seedDbData projects', () => {
    const originalProjectNames = [
      'Desarrollo de un sistema para identificar geoposicionamiento en entorno de Internet de la Cosas (IoT)',
      'Universiteams',
      'Estrategias Didácticas Diversas y Contextualizadas para la Enseñanza de la Física en Carreras de Ingeniería',
    ];

    beforeEach(async () => {
      const seed = new Seed(conn);
      await seed.removeSeedDbData();
      await seed.seedDbData({ extraProjects: true });
    });

    const userByEmail = (email: string) =>
      conn.getRepository(User).findOneByOrFail({ email });

    it('should keep the original projects with their ids', async () => {
      const projects = await conn.getRepository(Project).find({
        where: [{ id: 1 }, { id: 2 }, { id: 3 }],
        order: { id: 'ASC' },
      });

      expect(projects.map((p) => p.name)).toEqual(originalProjectNames);
    });

    it('should seed enough projects to span at least five pages of ten', async () => {
      expect(await conn.getRepository(Project).count()).toBeGreaterThanOrEqual(
        60,
      );
    });

    it('should vary the types, the end dates and the departments', async () => {
      const [{ formal, informal, down, multi, years }] = await conn.query(`
        SELECT
          count(*) FILTER (WHERE type = 'Formal')::int AS formal,
          count(*) FILTER (WHERE type = 'Informal')::int AS informal,
          count(*) FILTER (WHERE "endDate" < '2024-01-01')::int AS down,
          (SELECT count(*)::int FROM (
             SELECT "projectId" FROM project_research_department
             GROUP BY "projectId" HAVING count(*) > 1) m) AS multi,
          count(DISTINCT extract(year FROM "creationDate"))::int AS years
        FROM project`);

      expect(formal).toBeGreaterThanOrEqual(20);
      expect(informal).toBeGreaterThanOrEqual(20);
      expect(down).toBeGreaterThanOrEqual(10);
      expect(multi).toBeGreaterThanOrEqual(10);
      expect(years).toBeGreaterThanOrEqual(6);
    });

    it('should share keywords among several projects but not all', async () => {
      for (const term of ['inteligencia artificial', 'energía', 'salud']) {
        const count = await conn
          .getRepository(Project)
          .createQueryBuilder('p')
          .where('p.name ILIKE :term OR p.description ILIKE :term', {
            term: `%${term}%`,
          })
          .getCount();
        expect(count).toBeGreaterThanOrEqual(4);
        expect(count).toBeLessThan(40);
      }
    });

    it('should seed descriptions with rich text and long plain text', async () => {
      const projects = await conn
        .getRepository(Project)
        .createQueryBuilder('p')
        .addSelect('p.description')
        .getMany();
      const descriptions = projects.map((p) => p.description ?? '');

      expect(
        descriptions.some((d) => d.includes('<ul>') && d.includes('<a ')),
      ).toBe(true);
      expect(descriptions.some((d) => projectSummary(d)?.endsWith('…'))).toBe(
        true,
      );
    });

    it('should give user1 and user2 projects, requests, invitations and favorites', async () => {
      for (const email of ['user1@example.com', 'user2@example.com']) {
        const user = await userByEmail(email);
        const enrollments = await conn
          .getRepository(Enrollment)
          .find({ where: { user: { id: user.id } } });

        const accepted = enrollments.filter(
          (e) => e.requestState === RequestState.Accepted,
        );
        const pending = enrollments.filter(
          (e) => e.requestState === RequestState.Pending,
        );
        expect(accepted.length).toBeGreaterThanOrEqual(5);
        expect(accepted.some((e) => e.role === ProjectRole.Leader)).toBe(true);
        expect(pending.some((e) => e.senderId == null)).toBe(true);
        expect(pending.some((e) => e.senderId != null)).toBe(true);
        expect(
          await conn
            .getRepository(Favorite)
            .count({ where: { userId: user.id } }),
        ).toBeGreaterThanOrEqual(2);
      }
    });

    it('should leave the unverified user16 without enrollments', async () => {
      const user = await userByEmail('user16@example.com');

      expect(
        await conn
          .getRepository(Enrollment)
          .count({ where: { user: { id: user.id } } }),
      ).toBe(0);
    });

    it('should spread the member counts from 1 to about 10', async () => {
      const counts: { userCount: number }[] = await conn.query(
        'SELECT DISTINCT "userCount" FROM project',
      );
      const values = counts.map((c) => Number(c.userCount));

      expect(Math.min(...values)).toBe(1);
      expect(Math.max(...values)).toBeGreaterThanOrEqual(9);
    });

    it('should keep the counters in line with the enrollments and favorites', async () => {
      const [{ wrong }] = await conn.query(`
        SELECT count(*)::int AS wrong FROM project p
        WHERE p."userCount" <> (SELECT count(*) FROM enrollment e
                WHERE e."projectId" = p.id AND e."requestState" = 'Accepted')
           OR p."favoriteCount" <> (SELECT count(*) FROM favorite f
                WHERE f."projectId" = p.id)`);

      expect(wrong).toBe(0);
    });

    it('should be deterministic', async () => {
      const snapshot = () =>
        conn.query(
          `SELECT p.id, p.name, p."creationDate", p."userCount",
                  (SELECT string_agg(e."userId" || ':' || e."requestState", ',' ORDER BY e.id)
                   FROM enrollment e WHERE e."projectId" = p.id) AS enrollments
           FROM project p ORDER BY p.id`,
        );
      const first = await snapshot();

      const seed = new Seed(conn);
      await seed.removeSeedDbData();
      await seed.seedDbData({ extraProjects: true });

      expect(await snapshot()).toEqual(first);
    });
  });
});
