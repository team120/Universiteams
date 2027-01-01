import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import { DataSource } from 'typeorm';
import { BrevoEmailSender } from '../../src/email/brevo.email-sender';
import { NodemailerEmailSender } from '../../src/email/nodemailer.email-sender';
import { SendGridEmailSender } from '../../src/email/sendgrid.email-sender';
import { Facility } from '../../src/facility/facility.entity';
import { IngestProjectsUseCase } from '../../src/project-ingestion/application/ingest-projects.use-case';
import {
  PROJECT_SOURCES,
  ProjectSource,
} from '../../src/project-ingestion/application/ports';
import { SourceProject } from '../../src/project-ingestion/domain/scraped-project';
import { ProjectIngestionModule } from '../../src/project-ingestion/project-ingestion.module';
import { Project, ProjectOrigin } from '../../src/project/project.entity';
import { ProjectModule } from '../../src/project/project.module';
import { ResearchDepartment } from '../../src/research-department/department.entity';
import { CURRENT_DATE_SERVICE } from '../../src/utils/current-date';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';
import { commonImportsArray } from '../utils/common-imports.e2e';
import { CurrentDateE2EMock } from '../utils/current-date.e2e-mock';

const today = new CurrentDateE2EMock().get();
const facilityName = 'Regional San Nicolás';
const outsider = { email: 'user8@example.com', password: 'Password_8' };

const finished: SourceProject = {
  sourceId: 'utn-rectorado',
  url: 'https://utn.example/table',
  institution: {
    name: 'Universidad Tecnológica Nacional',
    abbreviation: 'UTN',
  },
  code: 'MATCSN8652',
  title: 'VALORIZACIÓN DE CENIZAS',
  director: 'Gisela Pelozo',
  facility: { name: facilityName, abbreviation: 'FRSN' },
  department: { name: 'Materiales', abbreviation: 'MA' },
  startDate: '2015-04-01',
  endDate: '2016-03-31',
};
const running: SourceProject = {
  ...finished,
  code: 'SNTOEC977',
  title: 'GESTIÓN DE LAS ORGANIZACIONES',
  director: 'Ana Ruiz',
  department: { name: 'Tecnología de las Organizaciones', abbreviation: 'TO' },
  endDate: '2999-12-31',
};
// The faculty's own list: the same project with a later end and a co-director
const runningInFaculty: SourceProject = {
  ...running,
  sourceId: 'utn-frsn',
  url: 'https://frsn.example/02.pdf',
  coDirector: 'Luis Paz',
  department: undefined,
};

describe('Scraped projects (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;
  let ingestion: IngestProjectsUseCase;
  let listed: { general: SourceProject[]; faculty: SourceProject[] };

  const source = (
    id: string,
    name: string,
    projects: () => SourceProject[],
  ): ProjectSource => ({
    id,
    name,
    url: `https://${id}.example`,
    fetchProjects: async () => projects(),
  });

  const list = async (query = '') => {
    const res = await request(app.getHttpServer()).get(`/projects${query}`);
    expect(res.status).toBe(200);
    return res.body;
  };
  // The list leaves finished projects out unless isDown=true asks for them
  const scrapedProjects = async () => [
    ...(await list('?origin=scraped&limit=100')).projects,
    ...(await list('?origin=scraped&isDown=true&limit=100')).projects,
  ];
  const scraped = async (code: string) =>
    (await scrapedProjects()).find(
      (project: { externalCode: string }) => project.externalCode === code,
    );

  const removeScrapedData = async () => {
    await conn
      .getRepository(Project)
      .createQueryBuilder()
      .delete()
      .where('origin = :origin', { origin: ProjectOrigin.Scraped })
      .execute();
    const facility = await conn
      .getRepository(Facility)
      .findOne({ where: { name: facilityName } });
    if (!facility) return;
    await conn
      .getRepository(ResearchDepartment)
      .delete({ facility: { id: facility.id } });
    await conn.getRepository(Facility).delete(facility.id);
  };

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [...commonImportsArray, ProjectModule, ProjectIngestionModule],
    })
      .overrideProvider(SendGridEmailSender)
      .useValue({})
      .overrideProvider(BrevoEmailSender)
      .useValue({})
      .overrideProvider(NodemailerEmailSender)
      .useValue({})
      .overrideProvider(CURRENT_DATE_SERVICE)
      .useValue(new CurrentDateE2EMock())
      .overrideProvider(PROJECT_SOURCES)
      .useValue([
        source('utn-rectorado', 'UTN Rectorado', () => listed.general),
        source(
          'utn-frsn',
          'UTN Facultad Regional San Nicolás',
          () => listed.faculty,
        ),
      ])
      .compile();
    app = moduleFixture.createNestApplication({ routeConflictPolicy });
    app.use(cookieParser());
    await app.init();

    conn = app.get(DataSource);
    await conn.runMigrations();
    ingestion = app.get(IngestProjectsUseCase);
  });

  beforeEach(async () => {
    listed = { general: [finished, running], faculty: [runningInFaculty] };
    await ingestion.execute();
  });

  afterEach(async () => {
    // The e2e suites share one database, and others count its projects
    await removeScrapedData();
    await conn.query('REFRESH MATERIALIZED VIEW project_search_index');
    // Or the spelling suggestions of other suites would come from scraped words
    await conn.query('REFRESH MATERIALIZED VIEW unique_words');
  });

  afterAll(async () => {
    await app.close();
  });

  it('should list scraped and native projects together, each with its origin', async () => {
    const nativeOnly = await list('?origin=native&limit=100');
    const scrapedOnly = await list('?origin=scraped&limit=100');
    const finishedScraped = await list('?origin=scraped&isDown=true');
    const all = await list('?limit=100');

    expect(scrapedOnly.projectCount).toBe(1);
    expect(finishedScraped.projectCount).toBe(1);
    expect(nativeOnly.projectCount).toBeGreaterThan(0);
    expect(all.projectCount).toBe(
      nativeOnly.projectCount + scrapedOnly.projectCount,
    );
    for (const project of nativeOnly.projects) {
      expect(project).toMatchObject({
        origin: 'native',
        externalCode: null,
        director: null,
        sources: [],
      });
    }
    for (const project of scrapedOnly.projects) {
      expect(project.origin).toBe('scraped');
    }
  });

  it('should show what the sources say of a scraped project, the most specific source first', async () => {
    const project = await scraped('SNTOEC977');

    expect(project).toMatchObject({
      name: 'Gestión de las organizaciones',
      origin: 'scraped',
      type: 'Formal',
      externalCode: 'SNTOEC977',
      director: 'Ana Ruiz',
      coDirector: 'Luis Paz',
      startDate: '2015-04-01',
      endDate: '2999-12-31',
      isDown: false,
      summary: null,
      userCount: 0,
      enrollments: [],
      sources: [
        {
          id: 'utn-frsn',
          name: 'UTN Facultad Regional San Nicolás',
          url: 'https://frsn.example/02.pdf',
          readOn: today,
        },
        {
          id: 'utn-rectorado',
          name: 'UTN Rectorado',
          url: 'https://utn.example/table',
          readOn: today,
        },
      ],
    });
    expect(project.researchDepartments).toHaveLength(1);
    expect(project.researchDepartments[0]).toMatchObject({
      name: 'Tecnología de las Organizaciones',
      facility: {
        name: facilityName,
        institution: { name: 'Universidad Tecnológica Nacional' },
      },
    });

    const res = await request(app.getHttpServer()).get(
      `/projects/${project.id}`,
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      origin: 'scraped',
      externalCode: 'SNTOEC977',
      description: null,
      sources: [{ id: 'utn-frsn' }, { id: 'utn-rectorado' }],
    });
  });

  it('should tell from the end date whether a scraped project is finished', async () => {
    expect((await scraped('MATCSN8652')).isDown).toBe(true);

    const finishedOnes = await list('?origin=scraped&isDown=true');
    expect(
      finishedOnes.projects.map(
        (project: { externalCode: string }) => project.externalCode,
      ),
    ).toEqual(['MATCSN8652']);
  });

  it('should find a scraped project by its title', async () => {
    const found = await list('?generalSearch=cenizas&isDown=true');

    expect(
      found.projects.map(
        (project: { externalCode: string }) => project.externalCode,
      ),
    ).toContain('MATCSN8652');
  });

  it.each([
    ['its code', 'MATCSN8652', 'MATCSN8652'],
    ['the start of its code', 'matcsn', 'MATCSN8652'],
    ["its director's surname", 'pelozo', 'MATCSN8652'],
    ["its co-director's surname", 'paz', 'SNTOEC977'],
  ])('should find a scraped project by %s', async (_, search, code) => {
    const found = [
      ...(await list(`?generalSearch=${search}`)).projects,
      ...(await list(`?generalSearch=${search}&isDown=true`)).projects,
    ];

    expect(
      found.map((project: { externalCode: string }) => project.externalCode),
    ).toEqual([code]);
  });

  it('should update the stored projects on the next run, and stop listing the ones no source has', async () => {
    const suggested = () =>
      conn.query(`SELECT word FROM unique_words WHERE word = 'matcsn8652'`);
    expect(await suggested()).toHaveLength(1);
    const before = await scraped('SNTOEC977');
    listed = {
      general: [{ ...running, director: 'Otra Directora' }],
      faculty: [runningInFaculty],
    };
    listed.faculty = [{ ...runningInFaculty, director: 'Otra Directora' }];

    const result = await ingestion.execute();

    expect(result).toMatchObject({ created: 0, updated: 1, removed: 1 });
    const after = await scraped('SNTOEC977');
    expect(after.id).toBe(before.id);
    expect(after.director).toBe('Otra Directora');
    expect(await scraped('MATCSN8652')).toBeUndefined();
    // Nor are its words suggested as a spelling correction
    expect(await suggested()).toHaveLength(0);

    // Listed again by its source: the same project comes back
    listed = { general: [finished, running], faculty: [runningInFaculty] };
    expect(await ingestion.execute()).toMatchObject({
      created: 0,
      updated: 2,
      removed: 0,
    });
    expect(await scraped('MATCSN8652')).toBeDefined();
  });

  it('should leave native projects as they were', async () => {
    const before = await list('?origin=native&limit=100');

    await ingestion.execute();

    expect(await list('?origin=native&limit=100')).toEqual(before);
  });

  it('should store a scraped project with the name of a native one', async () => {
    const native = await conn
      .getRepository(Project)
      .findOne({ where: { id: 1 } });
    listed.general = [{ ...finished, title: native.name }, running];

    await ingestion.execute();

    expect((await scraped('MATCSN8652')).name).toBe(native.name);
  });

  it('should reject an unknown origin', async () => {
    const res = await request(app.getHttpServer()).get(
      '/projects?origin=imported',
    );

    expect(res.status).toBe(400);
  });

  it('should not take enrollment requests for a scraped project', async () => {
    const project = await scraped('SNTOEC977');
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send(outsider);

    const res = await request(app.getHttpServer())
      .post(`/projects/${project.id}/enroll-request`)
      .set('Cookie', login.header['set-cookie'])
      .send({ message: 'Quiero sumarme' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe(
      'Este proyecto fue importado de una fuente pública y todavía no acepta solicitudes de inscripción',
    );
  });
});
