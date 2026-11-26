import { createApp } from './app.js';
import { config } from './config.js';
import { logger } from './lib/logger.js';
import { pool } from './db/pool.js';

const app = createApp();
import { resumePendingEvaluations } from './ai/engine.js';
resumePendingEvaluations().then((n) => n && logger.info(`${n} évaluation(s) en attente relancée(s)`)).catch((err) => logger.warn({ err }, 'resume failed'));
const server = app.listen(config.PORT, () => logger.info(`FoSyCo Campus AI API → http://localhost:${config.PORT}`));
const shutdown = () => { server.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(1), 10_000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
