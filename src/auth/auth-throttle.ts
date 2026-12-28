import { hours, minutes } from '@nestjs/throttler';

export const authThrottle = {
  login: { limit: 10, ttl: minutes(1) },
  // Failed attempts count too, and a whole class can share its university's IP
  register: { limit: 30, ttl: hours(1) },
  forgotPassword: { limit: 5, ttl: minutes(15) },
  resetPassword: { limit: 10, ttl: minutes(15) },
};

export const throttledMessage =
  'Demasiados intentos. Vuelva a intentarlo más tarde.';
