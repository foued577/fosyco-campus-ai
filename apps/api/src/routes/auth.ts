import { Router } from 'express';
import { z } from 'zod';
import { withAnon, withDb } from '../db/pool.js';
import { ah, parse } from '../lib/http.js';
import { newToken, sha256, hashPassword, verifyPassword, dummyVerify, passwordSchemaRules } from '../auth/crypto.js';
import { SESSION_COOKIE, cookieOptions, requireAuth, ctxOf, resolveRole, dbFor } from '../auth/middleware.js';
import { config } from '../config.js';
import { HttpError, badRequest, forbidden, unauthorized } from '../lib/errors.js';
import { sendMail } from '../lib/mailer.js';
import { audit } from '../lib/audit.js';

export const authRouter = Router();
const password = z.string().min(passwordSchemaRules.min).max(passwordSchemaRules.max);
const ttl = `${config.SESSION_TTL_HOURS} hours`;

export async function openSession(res: import('express').Response, req: import('express').Request, userId: string, tenantId: string | null) {
  const token = newToken();
  await withAnon((db) => db.query('SELECT auth_create_session($1,$2,$3,$4,$5,$6::interval)',
    [userId, sha256(token), tenantId, req.ip ?? null, (req.get('user-agent') ?? '').slice(0, 300), ttl]));
  res.cookie(SESSION_COOKIE, token, cookieOptions());
}

authRouter.post('/login', ah(async (req, res) => {
  const body = parse(z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) }), req.body);
  const user = (await withAnon((db) => db.query('SELECT * FROM auth_find_user($1)', [body.email.toLowerCase()]))).rows[0];
  if (!user) { await dummyVerify(body.password); throw unauthorized('invalid_credentials'); }
  if (user.locked_until && new Date(user.locked_until) > new Date()) throw new HttpError(423, 'account_locked');
  const ok = await verifyPassword(user.password_hash, body.password);
  await withAnon((db) => db.query('SELECT auth_record_login($1,$2)', [user.id, ok]));
  if (!ok) throw unauthorized('invalid_credentials');
  if (user.status !== 'active') throw forbidden('account_disabled');

  const memberships = (await withAnon((db) => db.query('SELECT * FROM auth_user_memberships($1)', [user.id]))).rows;
  const first = memberships.find((m) => m.status === 'active' && m.tenant_status === 'active');
  await openSession(res, req, user.id, first?.tenant_id ?? null);
  res.json({ ok: true });
}));

authRouter.post('/logout', ah(async (req, res) => {
  if (req.auth) await dbFor(req, (db) => db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.auth!.sessionId]));
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
}));

authRouter.get('/me', requireAuth, ah(async (req, res) => {
  const a = req.auth!;
  const data = await dbFor(req, async (db) => {
    const u = (await db.query('SELECT id, email, display_name, locale, is_super_admin, created_at FROM users WHERE id = $1', [a.userId])).rows[0];
    let tenant = null;
    if (a.tenantId) {
      tenant = (await db.query('SELECT id, slug, name, branding, settings, plan_id FROM tenants WHERE id = $1', [a.tenantId])).rows[0] ?? null;
      if (tenant) {
        const { entitlements } = await import('../lib/quotas.js');
        tenant.entitlements = await entitlements(db, a.tenantId);
      }
    }
    const profile = a.role === 'student'
      ? (await db.query('SELECT completed FROM student_profiles WHERE user_id = $1', [a.userId])).rows[0] ?? { completed: false }
      : null;
    return { user: u, tenant, profile };
  });
  res.json({
    ...data, role: a.role, isSuper: a.isSuper,
    memberships: a.memberships.filter((m) => m.status === 'active' && m.tenant_status === 'active')
      .map((m) => ({ tenantId: m.tenant_id, name: m.tenant_name, slug: m.tenant_slug, role: m.role })),
  });
}));

authRouter.post('/switch-tenant', requireAuth, ah(async (req, res) => {
  const { tenantId } = parse(z.object({ tenantId: z.string().uuid() }), req.body);
  const r = resolveRole(req.auth!.memberships, tenantId);
  if (!r.tenantId) throw forbidden('not_a_member');
  await dbFor(req, (db) => db.query('UPDATE sessions SET tenant_id = $1 WHERE id = $2', [tenantId, req.auth!.sessionId]));
  res.json({ ok: true });
}));

authRouter.patch('/me', requireAuth, ah(async (req, res) => {
  const b = parse(z.object({ display_name: z.string().trim().min(1).max(80).optional(), locale: z.enum(['fr', 'en', 'ar']).optional() }), req.body);
  await dbFor(req, (db) => db.query(
    'UPDATE users SET display_name = coalesce($1, display_name), locale = coalesce($2, locale) WHERE id = $3',
    [b.display_name ?? null, b.locale ?? null, req.auth!.userId]));
  res.json({ ok: true });
}));

authRouter.post('/me/password', requireAuth, ah(async (req, res) => {
  const b = parse(z.object({ current: z.string().min(1), next: password }), req.body);
  await dbFor(req, async (db) => {
    const u = (await db.query('SELECT password_hash FROM users WHERE id = $1', [req.auth!.userId])).rows[0];
    if (!(await verifyPassword(u.password_hash, b.current))) throw badRequest('invalid_current_password');
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(b.next), req.auth!.userId]);
    await db.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL', [req.auth!.userId, req.auth!.sessionId]);
  });
  res.json({ ok: true });
}));

authRouter.post('/password/forgot', ah(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().email().max(254) }), req.body);
  const token = newToken();
  const r = await withAnon((db) => db.query('SELECT auth_create_password_reset($1,$2) AS uid', [email.toLowerCase(), sha256(token)]));
  if (r.rows[0]?.uid) {
    const link = `${config.PUBLIC_URL}/reset-password?token=${token}`;
    await sendMail(email, 'FoSyCo Campus AI – Réinitialisation du mot de passe',
      `Bonjour,\n\nPour choisir un nouveau mot de passe, ouvrez ce lien (valable 1 heure) :\n${link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.`);
  }
  // Réponse identique que l'e-mail existe ou non (pas d'énumération de comptes)
  res.json({ ok: true });
}));

authRouter.post('/password/reset', ah(async (req, res) => {
  const b = parse(z.object({ token: z.string().min(20).max(100), password }), req.body);
  const r = await withAnon(async (db) => db.query('SELECT auth_consume_password_reset($1,$2) AS ok', [sha256(b.token), await hashPassword(b.password)]));
  if (!r.rows[0].ok) throw badRequest('invalid_or_expired_token');
  res.json({ ok: true });
}));

/** RGPD : export des données personnelles de l'utilisateur connecté. */
authRouter.get('/me/export', requireAuth, ah(async (req, res) => {
  const uid = req.auth!.userId;
  const data = await withDb({ ...ctxOf(req) }, async (db) => {
    const q = async (sql: string) => (await db.query(sql, [uid])).rows;
    return {
      exported_at: new Date().toISOString(),
      user: (await q('SELECT id, email, display_name, locale, created_at, last_login_at FROM users WHERE id = $1'))[0],
      memberships: await q('SELECT tenant_id, role, status, created_at FROM memberships WHERE user_id = $1'),
      consents: await q('SELECT kind, granted, created_at FROM consents WHERE user_id = $1 ORDER BY created_at'),
      profile: (await q('SELECT data, updated_at FROM student_profiles WHERE user_id = $1'))[0] ?? null,
      documents: await q('SELECT id, filename, mime_type, size_bytes, created_at FROM student_documents WHERE user_id = $1'),
      simulations: await q('SELECT id, scenario_id, level, mode, status, started_at, ended_at FROM simulations WHERE student_user_id = $1'),
      messages: await q('SELECT simulation_id, role, content, created_at FROM messages WHERE student_user_id = $1 ORDER BY id'),
      evaluations: await q('SELECT simulation_id, overall_score, criteria, report, created_at FROM evaluations WHERE student_user_id = $1'),
      analyses: await q('SELECT result, created_at FROM project_analyses WHERE student_user_id = $1'),
      goals: await q('SELECT title, criterion, target_score, status, created_at FROM goals WHERE student_user_id = $1'),
    };
  });
  res.setHeader('Content-Disposition', 'attachment; filename="fosyco-mes-donnees.json"');
  res.json(data);
}));

/** RGPD : suppression de l'historique d'entretiens (le compte est conservé). */
authRouter.delete('/me/history', requireAuth, ah(async (req, res) => {
  const uid = req.auth!.userId;
  await withDb(ctxOf(req), async (db) => {
    await db.query('DELETE FROM simulations WHERE student_user_id = $1 AND tenant_id = $2', [uid, req.auth!.tenantId]);
    await db.query('DELETE FROM project_analyses WHERE student_user_id = $1 AND tenant_id = $2', [uid, req.auth!.tenantId]);
    await audit(db, req.auth!.tenantId, uid, 'student.history_deleted');
  });
  res.json({ ok: true });
}));

/** RGPD : suppression définitive du compte et de toutes les données associées. */
authRouter.delete('/me', requireAuth, ah(async (req, res) => {
  const b = parse(z.object({ password: z.string().min(1) }), req.body);
  if (req.auth!.isSuper) throw forbidden('super_admin_cannot_self_delete');
  await withDb({ userId: req.auth!.userId, isSuper: false }, async (db) => {
    const u = (await db.query('SELECT password_hash FROM users WHERE id = $1', [req.auth!.userId])).rows[0];
    if (!(await verifyPassword(u.password_hash, b.password))) throw badRequest('invalid_password');
  });
  // La suppression traverse plusieurs établissements : fonction dédiée, limitée à soi-même.
  await withDb({ userId: req.auth!.userId }, (db) => db.query('SELECT account_delete($1)', [req.auth!.userId]));
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
}));
