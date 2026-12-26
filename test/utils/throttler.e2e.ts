import { INestApplication } from '@nestjs/common';
import { ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';

export const resetThrottling = (app: INestApplication) => {
  const storage = app.get<ThrottlerStorageService>(ThrottlerStorage);
  const hitExpirations: unknown = Reflect.get(storage, 'hitExpirations');
  if (hitExpirations instanceof Map) {
    hitExpirations.clear();
  }
  storage.storage.clear();
};
