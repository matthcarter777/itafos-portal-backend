import pino from 'pino';
import { getConfig } from './env';
export const logger = pino({
  level: getConfig().LOG_LEVEL,
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.refreshToken', '*.accessToken', 'DATASUL_USERNAME', 'DATASUL_PASSWORD'],
    censor: '[REDACTED]',
  },
});
