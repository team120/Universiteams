import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { commonImportsArray } from './utils/common-imports.e2e';
import { AppController } from '../src/app.controller';
import { routeConflictPolicy } from '../src/utils/route-conflict.options';

describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [...commonImportsArray],
      controllers: [AppController],
    }).compile();

    app = moduleFixture.createNestApplication({ routeConflictPolicy });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('/ (GET)', async () => {
    await request(app.getHttpServer()).get('/').expect(302);
  });
});
