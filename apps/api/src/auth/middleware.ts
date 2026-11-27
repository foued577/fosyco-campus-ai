import type { Request, Response, NextFunction } from 'express';
import { withAnon, withDb, type DbContext, type Db } from '../db/pool.js';
import { sha256 } from './crypto.js';
import { allowedOrigins, config, isProd, toOrigin } from '../config.js';
import { logger } from '../lib/logger.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export const SESSION_COOKIE = 'fsc_session';
export type Role = 'admin' | 'collaborator' | 'student';

export interface Membership { tenant_id: string; role: Role; status: string; tenant_name: string; tenant_slug: string; tenant_status: string }
export interface AuthInfo {
  sessionId: string; userId: string; isSuper: boolean;
  tenantId: string | null; role: Role | null; memberships: Membership[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { auth?: AuthInfo } }
}

export function cookieOptions() {
  return {
    httpOnly: true, sameSite: 'lax' as const, secure: config.COOKIE_SECURE || isProd,
    path: '/', maxAge: config.SESSION_TTL_HOURS * 3600 * 1000,
  };
}

/** Rôle actif : appartenance active à un établissement actif. */
export function resolveRole(memberships: Membership[], tenantId: string | null) {
  const m = memberships.find((x) => x.tenant_id === tenantId && x.status === 'active' && x.tenant_status === 'active');
  return m ? { tenantId: m.tenant_id, role: m.role } : { tenantId: null, role: null };
}

export async function loadSession(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token || typeof token !== 'string') return next();
  try {
    const info = await withAnon(async (db) => {
      const s = (await db.query('SELECT * FROM auth_resolve_session($1)', [sha256(token)])).rows[0];
      if (!s || s.user_status !== 'active') return null;
      const memberships = (await db.query('SELECT * FROM auth_user_memberships($1)', [s.user_id])).rows as Membership[];
      return { s, memberships };
    });
    if (info) {
      const { tenantId, role } = resolveRole(info.memberships, info.s.tenant_id);
      req.auth = {
        sessionId: info.s.session_id, userId: info.s.user_id, isSuper: info.s.is_super_admin,
        tenantId, role, memberships: info.memberships,
      };
    }
    next();
  } catch (e) { next(e); }
}

/**
 * Protection CSRF : toute requête modifiante doit porter l'en-tête X-FoSyCo-CSRF
 * (impossible à poser cross-origin sans pré-vol CORS) et, si présent, un Origin autorisé.
 * Origines acceptées : PUBLIC_URL, ALLOWED_ORIGINS (normalisées), ou l'hôte de l'API lui-même
 * (accès direct sans proxy). Derrière le proxy Cloudflare, l'hôte vu par l'API est celui de Render :
 * c'est donc PUBLIC_URL / ALLOWED_ORIGINS qui doivent contenir le domaine Pages.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-fosyco-csrf') !== '1') return next(forbidden('csrf'));
  const origin = req.get('origin');
  if (origin !== undefined) {
    const normalized = toOrigin(origin);
    const self = toOrigin(`${req.protocol}://${req.get('host')}`);
    if (!normalized || (!allowedOrigins.includes(normalized) && normalized !== self)) {
      logger.warn({ origin, allowedOrigins, path: req.path }, 'requête refusée : origine non autorisée (vérifier PUBLIC_URL / ALLOWED_ORIGINS)');
      return next(forbidden('csrf_origin'));
    }
  }
  next();
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(unauthorized());
  next();
}
export function requireSuper(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(unauthorized());
  if (!req.auth.isSuper) return next(forbidden());
  next();
}
export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.auth) return next(unauthorized());
  if (!req.auth.role || !req.auth.tenantId) return next(forbidden('no_active_tenant'));
  if (!roles.includes(req.auth.role)) return next(forbidden());
  next();
};

/** Contexte DB dérivé de la session : c'est lui que la RLS évalue. */
export function ctxOf(req: Request): DbContext {
  const a = req.auth;
  if (!a) return {};
  return { userId: a.userId, tenantId: a.tenantId, role: a.role, isSuper: false };
}
/** Contexte Super Admin : à n'utiliser que derrière requireSuper. */
export function superCtx(req: Request): DbContext {
  if (!req.auth?.isSuper) throw forbidden();
  return { userId: req.auth.userId, tenantId: null, role: null, isSuper: true };
}
export const dbFor = <T>(req: Request, fn: (db: Db) => Promise<T>) => withDb(ctxOf(req), fn);
export const dbSuper = <T>(req: Request, fn: (db: Db) => Promise<T>) => withDb(superCtx(req), fn);
