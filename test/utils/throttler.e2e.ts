import { INestApplication } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';

export const resetThrottling = (app: INestApplication) => {
  const storage = app.get<ThrottlerStorageService>(ThrottlerStorage);
  storage.onApplicationShutdown();
  storage.storage.clear();
};
