import { HealthCheckError } from '@nestjs/terminus';
import { Queue } from 'bull';
import { RedisHealthIndicator } from './redis.health';

describe('RedisHealthIndicator', () => {
  const indicatorPinging = (ping: () => Promise<string>) =>
    new RedisHealthIndicator({ client: { ping } } as unknown as Queue);

  const failureOf = async (check: Promise<unknown>) => {
    try {
      await check;
    } catch (error) {
      return error;
    }
    throw new Error('The check passed');
  };

  it('reports Redis up when it answers the ping', async () => {
    const indicator = indicatorPinging(() => Promise.resolve('PONG'));

    await expect(indicator.pingCheck('redis', 1000)).resolves.toEqual({
      redis: { status: 'up' },
    });
  });

  it('reports Redis down with the error when the ping fails', async () => {
    const indicator = indicatorPinging(() =>
      Promise.reject(new Error('Connection is closed.')),
    );

    const error = await failureOf(indicator.pingCheck('redis', 1000));

    expect(error).toBeInstanceOf(HealthCheckError);
    expect((error as HealthCheckError).causes).toEqual({
      redis: { status: 'down', message: 'Connection is closed.' },
    });
  });

  it('reports Redis down when the ping takes longer than the timeout', async () => {
    const indicator = indicatorPinging(() => new Promise<string>(() => null));

    const error = await failureOf(indicator.pingCheck('redis', 20));

    expect(error).toBeInstanceOf(HealthCheckError);
    expect((error as HealthCheckError).causes).toEqual({
      redis: { status: 'down', message: 'timeout of 20ms exceeded' },
    });
  });
});
