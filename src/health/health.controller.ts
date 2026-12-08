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
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly postgres: TypeOrmHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  // For monitoring from outside: 503 when Postgres or Redis is down. The container
  // healthcheck doesn't use it: Traefik stops routing to an unhealthy container, so a
  // Redis outage would take down routes that don't need Redis.
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.postgres.pingCheck('postgres', { timeout: checkTimeoutMs }),
      () => this.redis.pingCheck('redis', checkTimeoutMs),
    ]);
  }
}
