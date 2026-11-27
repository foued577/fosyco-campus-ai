import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import path from 'node:path';
import fs from 'node:fs';
import { config, isProd } from './config.js';
import { logger } from './lib/logger.js';
import { errorHandler } from './lib/http.js';
import { loadSession, csrfGuard } from './auth/middleware.js';
import { authRouter } from './routes/auth.js';
import { publicRouter } from './routes/public.js';
import { tenantRouter } from './routes/tenant.js';
import { superRouter } from './routes/super.js';
import { extraRouters } from './routes/index.js';
import { pool } from './db/pool.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  // Proxy frontal de confiance (Cloudflare Pages) : il transmet l'IP réelle, signée par un secret partagé.
  app.use((req, _res, next) => {
    const secret = config.PROXY_SHARED_SECRET;
    const ip = req.get('x-fosyco-client-ip');
    if (secret && ip && req.get('x-fosyco-proxy-secret') === secret && /^[0-9a-fA-F:.]{3,45}$/.test(ip)) {
      Object.defineProperty(req, 'ip', { value: ip, configurable: true });
    }
    next();
  });
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        workerSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.PUBLIC_URL.startsWith('https://') ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: config.PUBLIC_URL.startsWith('https://'),
  }));
  if (config.NODE_ENV !== 'test') app.use(pinoHttp({ logger, autoLogging: { ignore: (req: { url?: string }) => req.url === '/api/health' } }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  const limiter = (windowMs: number, limit: number, perSession = false) => rateLimit({
    windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    skip: () => config.NODE_ENV === 'test',
    // Utilisateur connecté : limite par session (une école entière peut partager une seule IP publique)
    keyGenerator: perSession
      ? (req) => { const s = req.cookies?.fsc_session; return typeof s === 'string' && s.length > 20 ? `s:${s.slice(0, 24)}` : `ip:${ipKeyGenerator(req.ip ?? '')}`; }
      : undefined,
    message: { error: 'rate_limited' },
  });
  app.use('/api', cookieParser());
  app.use('/api', limiter(60_000, config.RATE_LIMIT_PER_MINUTE, true));
  app.use('/api/auth/login', limiter(15 * 60_000, 20));
  app.use('/api/auth/password', limiter(15 * 60_000, 10));
  app.use('/api/public/sales-requests', limiter(60 * 60_000, 10));
  app.use('/api/public/invitations', limiter(15 * 60_000, 40));

  app.get('/api/health', async (_req, res) => {
    try { await pool.query('SELECT 1'); res.json({ status: 'ok' }); }
    catch { res.status(503).json({ status: 'db_unavailable' }); }
  });

  app.use('/api', loadSession, csrfGuard);
  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/tenant', tenantRouter);
  app.use('/api/super', superRouter);
  for (const [prefix, router] of extraRouters) app.use(prefix, router);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

  // En production, l'API sert aussi l'interface compilée (un seul service à déployer)
  const webDist = path.resolve(process.cwd(), '../web/dist');
  if (isProd && fs.existsSync(webDist)) {
    app.use(express.static(webDist, { maxAge: '1h', index: false }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
