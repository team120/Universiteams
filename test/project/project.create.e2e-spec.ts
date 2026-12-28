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
import { resetThrottling } from '../utils/throttler.e2e';

const takenNameMessage =
  'Ya existe un proyecto con el mismo nombre, por favor elige otro nombre';

describe('Project creation (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  let accessTokenCookie: string;

  const newProject = (name: string) => ({
    name,
    type: ProjectType.Informal,
    language: ProjectLanguage.SPANISH,
    interestsIds: [1],
    researchDepartmentsIds: [1],
  });

  const removeProjectByName = async (name: string, interestName?: string) => {
    const [project] = await conn.query(
      'SELECT id FROM project WHERE name = $1',
      [name],
    );
    if (project?.id !== undefined) {
      await conn.query('DELETE FROM project_interest WHERE "projectId" = $1', [
        project.id,
      ]);
      await conn.query(
        'DELETE FROM project_research_department WHERE "projectId" = $1',
        [project.id],
      );
      await conn.query('DELETE FROM enrollment WHERE "projectId" = $1', [
        project.id,
      ]);
      await conn.query('DELETE FROM project WHERE id = $1', [project.id]);
    }
    if (interestName) {
      await conn.query('DELETE FROM interest WHERE name = $1', [interestName]);
    }
  };

  beforeAll(async () => {
    const testingAppCreationResult = await createProjectTestingApp();
    app = testingAppCreationResult.app;
    app.use(cookieParser());

    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  beforeEach(async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'user1@example.com', password: 'Password_1' });
    accessTokenCookie = res.header['set-cookie'][0];
  });

  afterEach(async () => {
    await resetThrottling(app);
    // The e2e suites share one database: don't leave a seed project deleted
    await conn.getRepository(Project).restore(1);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('when the name is free', () => {
    it('should create the project', async () => {
      const name = `Proyecto con un nombre nuevo ${Date.now()}`;
      try {
        const res = await request(app.getHttpServer())
          .post('/projects')
          .set('Cookie', accessTokenCookie)
          .send(newProject(name));

        expect(res.status).toBe(201);
        const created = await conn
          .getRepository(Project)
          .findOne({ where: { name } });
        expect(created).not.toBeNull();
      } finally {
        await removeProjectByName(name);
      }
    });
  });

  describe('when the project creates its interest', () => {
    it('should create the project and link the new interest', async () => {
      const name = 'Proyecto con interés creado';
      const interestName = `Interés de proyecto ${Date.now()}`;
      try {
        const res = await request(app.getHttpServer())
          .post('/projects')
          .set('Cookie', accessTokenCookie)
          .send({
            ...newProject(name),
            interestsIds: [],
            interestsToCreate: [interestName],
          });

        expect(res.status).toBe(201);
        const created = await conn.getRepository(Project).findOne({
          where: { name },
          relations: { interests: true },
        });
        expect(created?.interests.map((interest) => interest.name)).toContain(
          interestName,
        );
      } finally {
        await removeProjectByName(name, interestName);
      }
    });
  });

  describe('when the project has no research departments', () => {
    it('should create the project without department links', async () => {
      const name = 'Proyecto sin departamentos';
      try {
        const res = await request(app.getHttpServer())
          .post('/projects')
          .set('Cookie', accessTokenCookie)
          .send({ ...newProject(name), researchDepartmentsIds: [] });

        expect(res.status).toBe(201);
        const created = await conn.getRepository(Project).findOne({
          where: { name },
          relations: { researchDepartments: true },
        });
        expect(created?.researchDepartments).toHaveLength(0);
      } finally {
        await removeProjectByName(name);
      }
    });
  });

  describe('when no interest is provided or created', () => {
    it('should return BadRequest with the required interest message', async () => {
      const name = 'Proyecto sin intereses';
      try {
        const res = await request(app.getHttpServer())
          .post('/projects')
          .set('Cookie', accessTokenCookie)
          .send({ ...newProject(name), interestsIds: [] });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe(
          'Al menos un interés es requerido para crear un proyecto',
        );
      } finally {
        await removeProjectByName(name);
      }
    });
  });

  describe('when the project language is unsupported', () => {
    it('should reject the project without creating a row', async () => {
      const name = 'Proyecto con idioma inválido';
      try {
        const res = await request(app.getHttpServer())
          .post('/projects')
          .set('Cookie', accessTokenCookie)
          .send({ ...newProject(name), language: 'klingon' });

        expect(res.status).toBe(400);
        expect(
          await conn.getRepository(Project).findOne({ where: { name } }),
        ).toBeNull();
      } finally {
        await removeProjectByName(name);
      }
    });
  });

  describe('when the project type is unsupported', () => {
    it('should reject the project', async () => {
      const name = 'Proyecto con tipo inválido';
      try {
        const res = await request(app.getHttpServer())
          .post('/projects')
          .set('Cookie', accessTokenCookie)
          .send({ ...newProject(name), type: 'bogus' });

        expect(res.status).toBe(400);
        expect(
          await conn.getRepository(Project).findOne({ where: { name } }),
        ).toBeNull();
      } finally {
        await removeProjectByName(name);
      }
    });
  });

  describe('when another project already has the name', () => {
    it('should return BadRequest with the taken name message', async () => {
      const existing = await conn
        .getRepository(Project)
        .findOne({ where: { id: 1 } });

      const res = await request(app.getHttpServer())
        .post('/projects')
        .set('Cookie', accessTokenCookie)
        .send(newProject(existing.name));

      expect(res.status).toBe(400);
      expect(res.body.message).toBe(takenNameMessage);
    });
  });

  describe('when a deleted project has the name', () => {
    it('should return BadRequest with the taken name message', async () => {
      const deleted = await conn
        .getRepository(Project)
        .findOne({ where: { id: 1 } });
      await conn.getRepository(Project).softDelete(deleted.id);

      const res = await request(app.getHttpServer())
        .post('/projects')
        .set('Cookie', accessTokenCookie)
        .send(newProject(deleted.name));

      expect(res.status).toBe(400);
      expect(res.body.message).toBe(takenNameMessage);
    });
  });

  describe('when an interest does not exist', () => {
    it('should return NotFound', async () => {
      const res = await request(app.getHttpServer())
        .post('/projects')
        .set('Cookie', accessTokenCookie)
        .send({ ...newProject('Proyecto sin interés'), interestsIds: [9999] });

      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Interés #9999 no encontrado');
    });
  });
});
