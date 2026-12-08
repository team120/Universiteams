import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckService,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { RedisHealthIndicator } from './redis.health';

// A dependency that doesn't answer within this time counts as down.
const checkTimeoutMs = 1000;

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly postgres: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  // Liveness: the process answers. It checks no dependency, so an outage of Postgres
  // or Redis never marks the container unhealthy. The Docker healthcheck uses it.
  @Get('livez')
  @HealthCheck()
  live() {
    return this.health.check([]);
  }

  // Readiness: Postgres and Redis answer, or 503. External monitoring polls it. With a
  // single replica it doesn't gate traffic: Traefik would drop the only instance, so a
  // Redis outage would take down the routes that don't need Redis.
  @Get('readyz')
  @HealthCheck()
  ready() {
    return this.health.check([
      () => this.postgres.pingCheck('postgres', { timeout: checkTimeoutMs }),
      () => this.redis.pingCheck('redis', checkTimeoutMs),
    ]);
  }
}
