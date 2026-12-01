import { requiredEnvVariables, validateEnv } from './env.validation';

const fullEnv = (): Record<string, unknown> =>
  Object.fromEntries(requiredEnvVariables.map((name) => [name, 'value']));

describe('validateEnv', () => {
  it('should return the config when every required variable is set', () => {
    const config = { ...fullEnv(), NODE_ENV: 'dev' };

    expect(validateEnv(config)).toBe(config);
  });

  it('should name the missing variable', () => {
    const config = fullEnv();
    delete config.SUPER_ADMIN_PASSWORD;

    expect(() => validateEnv(config)).toThrow(
      'Missing required environment variables: SUPER_ADMIN_PASSWORD',
    );
  });

  it('should name every missing variable', () => {
    const config = fullEnv();
    delete config.SUPER_ADMIN_EMAIL;
    delete config.REDIS_HOST;

    expect(() => validateEnv(config)).toThrow(
      /SUPER_ADMIN_EMAIL.*REDIS_HOST|REDIS_HOST.*SUPER_ADMIN_EMAIL/,
    );
  });

  it('should treat empty and blank values as missing', () => {
    const config = { ...fullEnv(), ACCESS_TOKEN_SECRET: '', EMAIL_USER: '  ' };

    expect(() => validateEnv(config)).toThrow(
      /ACCESS_TOKEN_SECRET, EMAIL_USER/,
    );
  });

  it('should not include variable values in the error', () => {
    const config = fullEnv();
    config.POSTGRES_PASSWORD = 'super-secret-value';
    delete config.POSTGRES_USER;

    expect(() => validateEnv(config)).toThrow(/^(?!.*super-secret-value)/s);
  });

  it('should not require optional variables', () => {
    expect(() => validateEnv(fullEnv())).not.toThrow();
    expect(requiredEnvVariables).not.toContain('NODE_ENV');
    expect(requiredEnvVariables).not.toContain('NEW_RELIC_LICENSE_KEY');
  });
});
