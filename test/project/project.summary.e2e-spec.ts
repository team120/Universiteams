import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { createProjectTestingApp } from './project.e2e.module';
import { Project } from '../../src/project/project.entity';

type ListedProject = { id: number; summary?: string | null };

describe('Project list summary (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  let originalDescriptions: Map<number, string>;

  const setDescription = async (id: number, description: string | null) => {
    if (!originalDescriptions.has(id)) {
      const project = await conn
        .getRepository(Project)
        .findOne({ where: { id }, select: { id: true, description: true } });
      originalDescriptions.set(id, project.description);
    }
    await conn.getRepository(Project).update(id, { description });
  };

  const listProjects = async (): Promise<ListedProject[]> => {
    const res = await request(app.getHttpServer()).get('/projects');
    expect(res.status).toBe(200);
    return res.body.projects;
  };

  const listedProject = async (id: number) =>
    (await listProjects()).find((project) => project.id === id);

  beforeAll(async () => {
    const testingAppCreationResult = await createProjectTestingApp();
    app = testingAppCreationResult.app;

    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
  });

  beforeEach(async () => {
    originalDescriptions = new Map();
  });

  afterEach(async () => {
    // The e2e suites share one database: put the seed descriptions back
    for (const [id, description] of originalDescriptions) {
      await conn.getRepository(Project).update(id, { description });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('should list a plain-text summary cut at a word boundary', async () => {
    const project = await listedProject(1);

    expect(project.summary).toBe(
      'Este proyecto formal tiene como objetivo desarrollar un sistema de geoposicionamiento en el contexto de Internet de las Cosas (IoT). Utilizando tecnologías como…',
    );
  });

  it('should list a summary for every project, without markup', async () => {
    const projects = await listProjects();

    expect(projects.length).toBeGreaterThan(0);
    for (const project of projects) {
      expect(project).toHaveProperty('summary');
      if (project.summary === null) continue;
      expect(project.summary).not.toMatch(/[<>]|\s{2}|^\s|\s$/);
      expect(project.summary.length).toBeLessThanOrEqual(161);
    }
  });

  it('should decode entities and join paragraphs with one space', async () => {
    await setDescription(
      1,
      '<p>Datos &amp; redes</p>\n<p>con&nbsp;<strong>Arduino</strong>.</p>',
    );

    expect((await listedProject(1)).summary).toBe('Datos & redes con Arduino.');
  });

  it.each([
    ['no description', null],
    ['an empty description', ''],
    ['a description that is only markup', '<p></p>'],
  ])('should list a null summary for %s', async (_, description) => {
    await setDescription(1, description);

    expect((await listedProject(1)).summary).toBeNull();
  });

  it('should not expose the full description in the list', async () => {
    const projects = await listProjects();

    for (const project of projects) {
      expect(project).not.toHaveProperty('description');
    }
  });

  it('should keep the single project response without a summary', async () => {
    const res = await request(app.getHttpServer()).get('/projects/1');

    expect(res.status).toBe(200);
    expect(res.body.description).toContain('<strong>Arduino</strong>');
    expect(res.body).not.toHaveProperty('summary');
  });
});
