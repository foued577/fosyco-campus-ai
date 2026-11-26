import pino from 'pino';
import { config } from '../config.js';

export const logger = pino({
  level: config.NODE_ENV === 'test' ? (process.env.TEST_LOG ?? 'silent') : config.LOG_LEVEL,
  redact: { paths: ['req.headers.cookie', 'req.headers.authorization', '*.password', '*.password_hash'], censor: '[redacted]' },
});
