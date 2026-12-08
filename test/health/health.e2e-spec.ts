import { getQueueToken } from '@nestjs/bull';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue } from 'bull';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { emailQueueProcessor } from '../../src/email/email.processor';
import { HealthModule } from '../../src/health/health.module';
import { commonImportsArray } from '../utils/common-imports.e2e';

describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [...commonImportsArray, HealthModule],
    }).compile();

    app = moduleFixture.createNestApplication({ logger: false });
    await app.init();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
  });

  it('answers 200 when Postgres and Redis are up', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.body).toEqual({
      status: 'ok',
      info: { postgres: { status: 'up' }, redis: { status: 'up' } },
      error: {},
      details: { postgres: { status: 'up' }, redis: { status: 'up' } },
    });
  });

  it('answers 503 when Redis is down', async () => {
    const queue = app.get<Queue>(getQueueToken(emailQueueProcessor));
    jest
      .spyOn(queue.client, 'ping')
      .mockRejectedValue(new Error('Connection is closed.'));

    const res = await request(app.getHttpServer()).get('/health').expect(503);

    expect(res.body).toEqual({
      status: 'error',
      info: { postgres: { status: 'up' } },
      error: { redis: { status: 'down', message: 'Connection is closed.' } },
      details: {
        postgres: { status: 'up' },
        redis: { status: 'down', message: 'Connection is closed.' },
      },
    });
  });

  it("answers 503 when Redis doesn't answer within a second", async () => {
    const queue = app.get<Queue>(getQueueToken(emailQueueProcessor));
    jest
      .spyOn(queue.client, 'ping')
      .mockReturnValue(new Promise<'PONG'>(() => null));

    const res = await request(app.getHttpServer()).get('/health').expect(503);

    expect(res.body.error).toEqual({
      redis: { status: 'down', message: 'timeout of 1000ms exceeded' },
    });
  });

  it('answers 503 when Postgres is down', async () => {
    jest
      .spyOn(app.get(DataSource), 'query')
      .mockRejectedValue(new Error('Connection terminated'));

    const res = await request(app.getHttpServer()).get('/health').expect(503);

    expect(res.body.status).toBe('error');
    expect(res.body.error.postgres.status).toBe('down');
    expect(res.body.info).toEqual({ redis: { status: 'up' } });
  });
});
