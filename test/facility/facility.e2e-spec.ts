import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as cookieParser from 'cookie-parser';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { FacilityE2EModule } from './facility.e2e.module';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';

describe('Facility Actions (e2e)', () => {
  let app: INestApplication;
  let conn: DataSource;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [FacilityE2EModule],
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

  it.each([
    ['/facilities/1', 'Ya existe una facilidad con ese nombre'],
    ['/research-departments/1', 'Ya existe un departamento con ese nombre'],
  ])(
    'should return BadRequest when an update to %s omits the name',
    async (url, message) => {
      const [{ systemRole }] = await conn.query(
        `SELECT "systemRole" FROM "user" WHERE id = 2`,
      );
      try {
        await conn.query(
          `UPDATE "user" SET "systemRole" = 'admin' WHERE id = 2`,
        );
        const login = await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'user2@example.com', password: 'Password_2' })
          .expect(200);

        const res = await request(app.getHttpServer())
          .put(url)
          .set('Cookie', login.header['set-cookie'][0])
          .send({});
        expect(res.status).toBe(400);
        expect(res.body.message).toBe(message);
      } finally {
        await conn.query(`UPDATE "user" SET "systemRole" = $1 WHERE id = 2`, [
          systemRole,
        ]);
      }
    },
  );

  it('should not delete a research department that has projects', async () => {
    const [{ systemRole }] = await conn.query(
      `SELECT "systemRole" FROM "user" WHERE id = 2`,
    );
    // Only a project references it, so no other foreign key can block the delete
    const [{ id: departmentId }] = await conn.query(
      `INSERT INTO research_department (name, abbreviation, "facilityId")
       VALUES ('E2E department with a project', 'E2E', 1) RETURNING id`,
    );
    const getProjectLinks = () =>
      conn.query(
        `SELECT "projectId" FROM project_research_department
         WHERE "researchDepartmentId" = $1`,
        [departmentId],
      );

    try {
      await conn.query(
        `INSERT INTO project_research_department ("projectId", "researchDepartmentId")
         VALUES (1, $1)`,
        [departmentId],
      );
      await conn.query(`UPDATE "user" SET "systemRole" = 'admin' WHERE id = 2`);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user2@example.com', password: 'Password_2' })
        .expect(200);

      const res = await request(app.getHttpServer())
        .delete(`/research-departments/${departmentId}`)
        .set('Cookie', login.header['set-cookie'][0]);

      expect(res.status).toBe(400);
      expect(res.body.message).toBe(
        'No se puede eliminar el departamento porque tiene proyectos asociados',
      );
      expect(await getProjectLinks()).toEqual([{ projectId: 1 }]);
    } finally {
      await conn.query(
        'DELETE FROM project_research_department WHERE "researchDepartmentId" = $1',
        [departmentId],
      );
      await conn.query('DELETE FROM research_department WHERE id = $1', [
        departmentId,
      ]);
      await conn.query(`UPDATE "user" SET "systemRole" = $1 WHERE id = 2`, [
        systemRole,
      ]);
    }
  });

  // Databases created before TypeORM 1.1 have NO ACTION here
  it.each([
    ['project_research_department', 'research_department'],
    ['project_interest', 'interest'],
    ['user_interest', 'interest'],
  ])(
    'should not cascade deletes to %s from %s',
    async (junctionTable, referencedTable) => {
      const foreignKeys = await conn.query(
        `SELECT confdeltype FROM pg_constraint
         WHERE contype = 'f' AND conrelid = $1::regclass AND confrelid = $2::regclass`,
        [junctionTable, referencedTable],
      );
      // 'a' is NO ACTION
      expect(foreignKeys).toEqual([{ confdeltype: 'a' }]);
    },
  );

  it('should only create and update facilities from explicit DTO fields', async () => {
    const [{ systemRole }] = await conn.query(
      `SELECT "systemRole" FROM "user" WHERE id = 2`,
    );
    const [{ name: institution2Name }] = await conn.query(
      'SELECT name FROM institution WHERE id = 2',
    );
    const [{ name: department1Name }] = await conn.query(
      'SELECT name FROM research_department WHERE id = 1',
    );
    const facilityName = `E2E nested facility ${Date.now()}`;
    const updatedFacilityName = `E2E updated facility ${Date.now()}`;
    let facilityId: number | undefined;

    try {
      await conn.query(`UPDATE "user" SET "systemRole" = 'admin' WHERE id = 2`);
      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'user2@example.com', password: 'Password_2' });
      const cookie = login.header['set-cookie'][0];

      const createResponse = await request(app.getHttpServer())
        .post('/facilities')
        .set('Cookie', cookie)
        .send({
          name: facilityName,
          abbreviation: 'E2E',
          institutionId: 1,
          id: 9999,
          institution: { id: 2, name: 'hacked' },
          researchDepartments: [{ id: 1, name: 'hacked' }],
        });

      expect(createResponse.status).toBe(201);
      const [createdFacility] = await conn.query(
        'SELECT id, "institutionId" FROM facility WHERE name = $1',
        [facilityName],
      );
      facilityId = createdFacility.id;
      expect(facilityId).not.toBe(9999);
      expect(createdFacility.institutionId).toBe(1);
      expect(
        await conn.query('SELECT name FROM institution WHERE id = 2'),
      ).toEqual([{ name: institution2Name }]);
      expect(
        await conn.query('SELECT name FROM research_department WHERE id = 1'),
      ).toEqual([{ name: department1Name }]);

      const updateResponse = await request(app.getHttpServer())
        .put(`/facilities/${facilityId}`)
        .set('Cookie', cookie)
        .send({
          name: updatedFacilityName,
          institution: { id: 2 },
        });

      expect(updateResponse.status).toBe(200);
      expect(
        await conn.query('SELECT "institutionId" FROM facility WHERE id = $1', [
          facilityId,
        ]),
      ).toEqual([{ institutionId: 1 }]);

      const nonStringAbbreviationResponse = await request(app.getHttpServer())
        .post('/facilities')
        .set('Cookie', cookie)
        .send({
          name: 'E2E non-string abbreviation',
          abbreviation: 42,
          institutionId: 1,
        });
      expect(nonStringAbbreviationResponse.status).toBe(400);

      const longAbbreviation = await request(app.getHttpServer())
        .post('/facilities')
        .set('Cookie', cookie)
        .send({
          name: 'E2E long abbreviation',
          abbreviation: 'x'.repeat(51),
          institutionId: 1,
        });
      expect(longAbbreviation.status).toBe(400);
    } finally {
      await conn.query(
        `DELETE FROM facility WHERE id = 9999 OR name = $1 OR name = $2`,
        [facilityName, updatedFacilityName],
      );
      await conn.query('DELETE FROM facility WHERE name = $1', [
        'E2E non-string abbreviation',
      ]);
      await conn.query('DELETE FROM facility WHERE name = $1', [
        'E2E long abbreviation',
      ]);
      await conn.query('UPDATE institution SET name = $1 WHERE id = 2', [
        institution2Name,
      ]);
      await conn.query(
        'UPDATE research_department SET name = $1 WHERE id = 1',
        [department1Name],
      );
      await conn.query(`UPDATE "user" SET "systemRole" = $1 WHERE id = 2`, [
        systemRole,
      ]);
    }
  });
});
