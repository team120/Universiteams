import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import { DataSource } from 'typeorm';
import { createProjectTestingApp } from './project.e2e.module';
import {
  Project,
  ProjectLanguage,
  ProjectType,
} from '../../src/project/project.entity';
import { Enrollment } from '../../src/enrollment/enrollment.entity';
import { resetThrottling } from '../utils/throttler.e2e';

const takenNameMessage =
  'Ya existe un proyecto con el mismo nombre, por favor elige otro nombre';

describe('Project update (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  let accessTokenCookie: string;
  // Project created by user1, who is its leader
  let ownProject: Project;

  beforeAll(async () => {
    const testingAppCreationResult = await createProjectTestingApp();
    app = testingAppCreationResult.app;
    app.use(cookieParser());

    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  beforeEach(async () => {
    ownProject = undefined;
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'user1@example.com', password: 'Password_1' });
    accessTokenCookie = res.header['set-cookie'][0];

    const name = 'Proyecto propio para renombrar';
    await request(app.getHttpServer())
      .post('/projects')
      .set('Cookie', accessTokenCookie)
      .send({
        name,
        type: ProjectType.Informal,
        language: ProjectLanguage.SPANISH,
        interestsIds: [1],
        researchDepartmentsIds: [1],
      })
      .expect(201);
    ownProject = await conn.getRepository(Project).findOne({ where: { name } });
  });

  afterEach(async () => {
    await resetThrottling(app);
    // The e2e suites share one database: leave it as it was
    await conn.getRepository(Project).restore(1);
    // Skipped when beforeEach failed before creating it, so its error shows
    if (ownProject?.id) {
      await conn
        .getRepository(Enrollment)
        .delete({ project: { id: ownProject.id } });
      await conn.getRepository(Project).delete(ownProject.id);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  const seedProject = (id: number) =>
    conn.getRepository(Project).findOne({ where: { id }, withDeleted: true });

  const rename = (name: string) =>
    request(app.getHttpServer())
      .put(`/projects/${ownProject.id}`)
      .set('Cookie', accessTokenCookie)
      .send({ name, type: ownProject.type });

  describe('when the name is free', () => {
    it('should rename the project', async () => {
      const name = 'Proyecto renombrado';
      const res = await rename(name);

      expect(res.status).toBe(200);
      const renamed = await conn
        .getRepository(Project)
        .findOne({ where: { id: ownProject.id } });
      expect(renamed.name).toBe(name);
    });
  });

  describe('when the project type is unsupported', () => {
    it('should reject the update without changing the project', async () => {
      const originalType = ownProject.type;
      const res = await request(app.getHttpServer())
        .put(`/projects/${ownProject.id}`)
        .set('Cookie', accessTokenCookie)
        .send({ type: 'bogus' });

      expect(res.status).toBe(400);
      const unchanged = await conn
        .getRepository(Project)
        .findOne({ where: { id: ownProject.id } });
      expect(unchanged.type).toBe(originalType);
    });
  });

  it('should preserve the BadRequest response for an update without a name', async () => {
    const res = await request(app.getHttpServer())
      .put(`/projects/${ownProject.id}`)
      .set('Cookie', accessTokenCookie)
      .send({ type: ownProject.type });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe(takenNameMessage);
  });

  describe('when another project already has the name', () => {
    it('should return BadRequest with the taken name message', async () => {
      const existing = await seedProject(1);

      const res = await rename(existing.name);

      expect(res.status).toBe(400);
      expect(res.body.message).toBe(takenNameMessage);
    });
  });

  describe('when a deleted project has the name', () => {
    it('should return BadRequest with the taken name message', async () => {
      const deleted = await seedProject(1);
      await conn.getRepository(Project).softDelete(deleted.id);

      const res = await rename(deleted.name);

      expect(res.status).toBe(400);
      expect(res.body.message).toBe(takenNameMessage);
    });
  });
});
