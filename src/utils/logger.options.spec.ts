import { Controller, Get, INestApplication, Res } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Response } from 'express';
import { LoggerModule, PinoLogger } from 'nestjs-pino';
import { Writable } from 'stream';
import * as request from 'supertest';
import { pinoHttpOptions } from './logger.options';

@Controller()
class SessionController {
  constructor(private readonly logger: PinoLogger) {}

  @Get('session')
  refresh(@Res({ passthrough: true }) response: Response) {
    this.logger.info('Refreshing the session');
    response.cookie('accessToken', 'issued-access-token');
    response.cookie('refreshToken', 'issued-refresh-token');
    return 'ok';
  }
}

@Controller()
class HealthProbeController {
  @Get('livez')
  live() {
    return { status: 'ok' };
  }

  @Get('readyz')
  ready() {
    return { status: 'ok' };
  }
}

describe('pinoHttpOptions', () => {
  let app: INestApplication;
  let lines: Record<string, any>[];

  beforeEach(async () => {
    lines = [];
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        chunk
          .toString()
          .split('\n')
          .filter((line: string) => line.trim() !== '')
          .forEach((line: string) => lines.push(JSON.parse(line)));
        callback();
      },
    });

    // prod writes JSON lines, which is what leaves the host; the other environments
    // pretty-print through a transport, which can't be combined with a stream.
    const moduleRef = await Test.createTestingModule({
      imports: [
        LoggerModule.forRoot({
          pinoHttp: [pinoHttpOptions('prod'), destination],
        }),
      ],
      controllers: [SessionController, HealthProbeController],
    }).compile();

    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('keeps session tokens out of every log line', async () => {
    await request(app.getHttpServer())
      .get('/session')
      .set(
        'Cookie',
        'accessToken=sent-access-token; refreshToken=sent-refresh-token',
      )
      .set('Authorization', 'Bearer sent-bearer-token')
      .expect(200);

    const output = lines.map((line) => JSON.stringify(line)).join('\n');
    expect(output).not.toMatch(
      /sent-access-token|sent-refresh-token|sent-bearer-token|issued-access-token|issued-refresh-token/,
    );
  });

  it('shows that the headers were there', async () => {
    await request(app.getHttpServer())
      .get('/session')
      .set('Cookie', 'accessToken=sent-access-token')
      .set('Authorization', 'Bearer sent-bearer-token')
      .expect(200);

    const handlerLine = lines.find(
      (line) => line.msg === 'Refreshing the session',
    );
    const completedLine = lines.find(
      (line) => line.msg === 'request completed',
    );

    expect(handlerLine.req.headers).toMatchObject({
      cookie: '[Redacted]',
      authorization: '[Redacted]',
    });
    expect(completedLine.req.headers).toMatchObject({
      cookie: '[Redacted]',
      authorization: '[Redacted]',
    });
    expect(completedLine.res.headers['set-cookie']).toBe('[Redacted]');
  });

  it('leaves health probes out of the request lines', async () => {
    await request(app.getHttpServer()).get('/livez').expect(200);
    await request(app.getHttpServer()).get('/readyz').expect(200);
    await request(app.getHttpServer()).get('/readyz?probe=1').expect(200);
    await request(app.getHttpServer()).get('/session').expect(200);

    const completedUrls = lines
      .filter((line) => line.msg === 'request completed')
      .map((line) => line.req.url);
    expect(completedUrls).toEqual(['/session']);
  });
});
