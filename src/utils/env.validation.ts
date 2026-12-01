// Variables the app can't run without. Optional ones (NODE_ENV, NEW_RELIC_LICENSE_KEY) are not listed.
export const requiredEnvVariables = [
  'FRONTEND_HOST',
  'FORGET_PASSWORD_URL',
  'EMAIL_CONFIRMATION_URL',
  'SAME_SITE_POLICY',
  'SECURE_COOKIE',
  'POSTGRES_HOST',
  'POSTGRES_PORT',
  'POSTGRES_DB',
  'POSTGRES_USER',
  'POSTGRES_PASSWORD',
  'REDIS_HOST',
  'REDIS_PORT',
  'EMAIL_USER',
  'ACCESS_TOKEN_SECRET',
  'REFRESH_TOKEN_SECRET',
  'EMAIL_VERIFICATION_LINK_SECRET',
  'FORGET_PASSWORD_VERIFICATION_LINK_SECRET',
  'SENDGRID_API_KEY',
  'SENDINBLUE_API_KEY',
  'SUPER_ADMIN_EMAIL',
  'SUPER_ADMIN_PASSWORD',
] as const;

// Used by ConfigModule.forRoot({ validate }). Errors name variables, never values.
export const validateEnv = (
  config: Record<string, unknown>,
): Record<string, unknown> => {
  const missing = requiredEnvVariables.filter((name) => {
    const value = config[name];
    return value === undefined || value === null || `${value}`.trim() === '';
  });

  if (missing.length > 0)
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}. ` +
        'Compare your env file with docker.dev.env.example.',
    );

  return config;
};
