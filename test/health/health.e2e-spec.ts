import { getQueueToken } from '@nestjs/bull';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Queue } from 'bull';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { emailQueueProcessor } from '../../src/email/email.processor';
import { HealthModule } from '../../src/health/health.module';
import { commonImportsArray } from '../utils/common-imports.e2e';
import { routeConflictPolicy } from '../../src/utils/route-conflict.options';

describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [...commonImportsArray, HealthModule],
    }).compile();

    app = moduleFixture.createNestApplication({
      logger: false,
      routeConflictPolicy,
    });
    await app.init();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  const failPostgres = () =>
    jest
      .spyOn(app.get(DataSource), 'query')
      .mockRejectedValue(new Error('Connection terminated'));

  const failRedis = () =>
    jest
      .spyOn(app.get<Queue>(getQueueToken(emailQueueProcessor)).client, 'ping')
      .mockRejectedValue(new Error('Connection is closed.'));

  describe('GET /livez', () => {
    it('answers 200 while the process responds', async () => {
      const res = await request(app.getHttpServer()).get('/livez').expect(200);

      expect(res.body).toEqual({
        status: 'ok',
        info: {},
        error: {},
        details: {},
      });
    });

    it('answers 200 even when Postgres and Redis are down', async () => {
      failPostgres();
      failRedis();

      await request(app.getHttpServer()).get('/livez').expect(200);
    });
  });

  describe('GET /readyz', () => {
    it('answers 200 when Postgres and Redis are up', async () => {
      const res = await request(app.getHttpServer()).get('/readyz').expect(200);

      expect(res.body).toEqual({
        status: 'ok',
        info: {
          postgres: { status: 'up', responseTime: expect.any(Number) },
          redis: { status: 'up' },
        },
        error: {},
        details: {
          postgres: { status: 'up', responseTime: expect.any(Number) },
          redis: { status: 'up' },
        },
      });
    });

    it('answers 503 when Redis is down', async () => {
      failRedis();

      const res = await request(app.getHttpServer()).get('/readyz').expect(503);

      expect(res.body).toEqual({
        status: 'error',
        info: { postgres: { status: 'up', responseTime: expect.any(Number) } },
        error: {
          redis: { status: 'down', message: 'Connection is closed.' },
        },
        details: {
          postgres: { status: 'up', responseTime: expect.any(Number) },
          redis: { status: 'down', message: 'Connection is closed.' },
        },
      });
    });

    it("answers 503 when Redis doesn't answer within a second", async () => {
      jest
        .spyOn(
          app.get<Queue>(getQueueToken(emailQueueProcessor)).client,
          'ping',
        )
        .mockReturnValue(new Promise<'PONG'>(() => null));

      const res = await request(app.getHttpServer()).get('/readyz').expect(503);

      expect(res.body.error).toEqual({
        redis: { status: 'down', message: 'timeout of 1000ms exceeded' },
      });
    });

    it('answers 503 when Postgres is down', async () => {
      failPostgres();

      const res = await request(app.getHttpServer()).get('/readyz').expect(503);

      expect(res.body.status).toBe('error');
      expect(res.body.error.postgres.status).toBe('down');
      expect(res.body.info).toEqual({ redis: { status: 'up' } });
    });
  });
});
