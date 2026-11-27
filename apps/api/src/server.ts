import { createApp } from './app.js';
import { config } from './config.js';
import { logger } from './lib/logger.js';
import { pool } from './db/pool.js';

const app = createApp();
import { resumePendingEvaluations } from './ai/engine.js';
import { migrate } from './db/migrate.js';
import { seedReference } from './db/seed.js';
// Au démarrage : migrations + données de référence + compte Super Admin depuis .env (idempotent)
if (config.MIGRATE_ON_START) {
  await migrate(undefined, (m) => logger.info(m));
  await seedReference(undefined, (m) => logger.info(m));
}
resumePendingEvaluations().then((n) => n && logger.info(`${n} évaluation(s) en attente relancée(s)`)).catch((err) => logger.warn({ err }, 'resume failed'));
import { withAnon } from './db/pool.js';
// Purge quotidienne selon la durée de conservation de chaque établissement
const purge = () => withAnon((db) => db.query('SELECT purge_expired_data() AS n')).then((r) => r.rows[0].n && logger.info(`purge RGPD : ${r.rows[0].n} entretien(s) supprimé(s)`)).catch((err) => logger.warn({ err }, 'purge failed'));
setTimeout(purge, 60_000).unref(); setInterval(purge, 24 * 3600_000).unref();
const server = app.listen(config.PORT, () => {
  logger.info(`FoSyCo Campus AI API → http://localhost:${config.PORT}`);
  logger.info({ publicUrl: config.PUBLIC_URL, allowedOrigins: config.allowedOrigins }, 'origines autorisées pour les requêtes modifiantes');
});
const shutdown = () => { server.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(1), 10_000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
