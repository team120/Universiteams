import { BullModule } from '@nestjs/bull';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { emailQueueProcessor } from '../email/email.processor';
import { HealthController } from './health.controller';
import { RedisHealthIndicator } from './redis.health';

@Module({
  imports: [
    // One JSON line per failed check, instead of a multi-line box in the logs.
    TerminusModule.forRoot({ errorLogStyle: 'json' }),
    BullModule.registerQueue({ name: emailQueueProcessor }),
  ],
  controllers: [HealthController],
  providers: [RedisHealthIndicator],
})
export class HealthModule {}
