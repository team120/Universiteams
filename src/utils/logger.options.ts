import type { Options } from 'pino-http';

// pino-http logs the request's and the response's headers on every request line, and
// every line logged while handling a request includes the request too. Those headers
// carry the session: the accessToken and refreshToken cookies, and the Set-Cookie
// headers that issue them. Their values are replaced with [Redacted].
export const redactedLogPaths = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
];

const healthRoutes = ['/livez', '/readyz'];

export function pinoHttpOptions(nodeEnv = process.env.NODE_ENV): Options {
  return {
    level: nodeEnv === 'prod' ? 'info' : 'debug',
    redact: redactedLogPaths,
    // The Docker healthcheck and monitoring poll these around the clock. A failed check
    // is still logged, by Terminus, so only the routine "request completed" lines go.
    autoLogging: {
      ignore: (req) => healthRoutes.includes(req.url?.split('?')[0]),
    },
    formatters: {
      level: (level: string) => new Object({ level: level }),
    },
    transport:
      nodeEnv !== 'prod'
        ? {
            target: 'pino-pretty',
            options: {
              colorize: true,
              levelFirst: true,
              translateTime: 'mm/dd/yyyy h:MM:ss TT Z',
            },
          }
        : undefined,
  };
}
