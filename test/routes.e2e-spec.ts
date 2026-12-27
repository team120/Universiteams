import { INestApplication, Logger, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseModule } from '../src/database/database.module';
import { routeConflictPolicy } from '../src/utils/route-conflict.options';
import { commonImportsArray } from './utils/common-imports.e2e';

// DatabaseModule runs the migrations, which fail on a schema the other suites synchronized
const [testDatabase] = commonImportsArray;

@Module({ imports: [testDatabase] })
class TestDatabaseModule {}

describe('Route conflicts (e2e)', () => {
  let app: INestApplication;
  let warn: jest.SpyInstance;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideModule(DatabaseModule)
      .useModule(TestDatabaseModule)
      .compile();

    warn = jest.spyOn(Logger.prototype, 'warn');
    app = moduleFixture.createNestApplication({ routeConflictPolicy });
    await app.init();
  });

  afterAll(async () => {
    warn.mockRestore();
    await app.close();
  });

  it('should only warn about the known shadowed routes', () => {
    const conflicts = warn.mock.calls
      .map(([message]) => String(message))
      .filter((message) => message.startsWith('Route '));

    expect(conflicts).toEqual([
      expect.stringContaining(
        'Route GET /projects/:id (ProjectController#getOne) is shadowed by GET /projects/softDeleted (ProjectController#getSoftDeleted)',
      ),
    ]);
  });

  it('should route /projects/softDeleted to its own handler', async () => {
    // getOne would answer 400, as 'softDeleted' is not a number
    await request(app.getHttpServer()).get('/projects/softDeleted').expect(401);
  });
});
