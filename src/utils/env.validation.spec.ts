import {
  requireEnv,
  requiredEnvVariables,
  validateEnv,
} from './env.validation';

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
      /EMAIL_USER, ACCESS_TOKEN_SECRET/,
    );
  });

  it('should not include variable values in the error', () => {
    const config = fullEnv();
    config.POSTGRES_PASSWORD = 'super-secret-value';
    delete config.POSTGRES_USER;

    let message = '';
    try {
      validateEnv(config);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('POSTGRES_USER');
    expect(message).not.toContain('super-secret-value');
  });

  it('should not require optional variables', () => {
    expect(() => validateEnv(fullEnv())).not.toThrow();
    expect(requiredEnvVariables).not.toContain('NODE_ENV');
    expect(requiredEnvVariables).not.toContain('NEW_RELIC_LICENSE_KEY');
  });
});

describe('requireEnv', () => {
  const original = process.env.TEST_REQUIRE_ENV;
  afterEach(() => {
    if (original === undefined) delete process.env.TEST_REQUIRE_ENV;
    else process.env.TEST_REQUIRE_ENV = original;
  });

  it('should return the value when set', () => {
    process.env.TEST_REQUIRE_ENV = 'value';

    expect(requireEnv('TEST_REQUIRE_ENV')).toBe('value');
  });

  it.each([undefined, '', '   '])(
    'should throw naming the variable when it is %p',
    (value) => {
      if (value === undefined) delete process.env.TEST_REQUIRE_ENV;
      else process.env.TEST_REQUIRE_ENV = value;

      expect(() => requireEnv('TEST_REQUIRE_ENV')).toThrow(
        'Missing required environment variable: TEST_REQUIRE_ENV',
      );
    },
  );
});
