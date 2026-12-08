import { InjectQueue } from '@nestjs/bull';
import { Injectable } from '@nestjs/common';
import {
  HealthCheckError,
  HealthIndicator,
  HealthIndicatorResult,
} from '@nestjs/terminus';
import { Queue } from 'bull';
import { emailQueueProcessor } from '../email/email.processor';

/**
 * Pings Redis on the email queue's own connection, the one the app enqueues on.
 * ioredis holds commands while it reconnects, so a ping to a Redis that's down would
 * wait until it's back: the timeout reports it down instead.
 */
@Injectable()
export class RedisHealthIndicator extends HealthIndicator {
  constructor(
    @InjectQueue(emailQueueProcessor) private readonly emailQueue: Queue,
  ) {
    super();
  }

  async pingCheck(
    key: string,
    timeoutMs: number,
  ): Promise<HealthIndicatorResult> {
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timeout of ${timeoutMs}ms exceeded`)),
        timeoutMs,
      );
    });

    try {
      await Promise.race([this.emailQueue.client.ping(), timeout]);
      return this.getStatus(key, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new HealthCheckError(
        'Redis check failed',
        this.getStatus(key, false, { message }),
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
