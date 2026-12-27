import { InjectQueue } from '@nestjs/bull';
import { Injectable } from '@nestjs/common';
import {
  HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { Queue } from 'bull';
import { emailQueueProcessor } from '../email/email.processor';

/**
 * Pings Redis on the email queue's own connection, the one the app enqueues on.
 * ioredis holds commands while it reconnects, so a ping to a Redis that's down would
 * wait until it's back: the timeout reports it down instead.
 */
@Injectable()
export class RedisHealthIndicator {
  constructor(
    @InjectQueue(emailQueueProcessor) private readonly emailQueue: Queue,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async pingCheck(
    key: string,
    timeoutMs: number,
  ): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check(key);
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timeout of ${timeoutMs}ms exceeded`)),
        timeoutMs,
      );
    });

    try {
      await Promise.race([this.emailQueue.client.ping(), timeout]);
      return indicator.up();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return indicator.down({ message });
    } finally {
      clearTimeout(timer);
    }
  }
}
