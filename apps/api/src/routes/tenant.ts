import { Router } from 'express';
import { z } from 'zod';
import { ah, parse } from '../lib/http.js';
import { requireRole, dbFor } from '../auth/middleware.js';
import { newToken, sha256 } from '../auth/crypto.js';
import { assertSeat, assertFeature, entitlements, usageSnapshot } from '../lib/quotas.js';
import { sendMail, mailEnabled } from '../lib/mailer.js';
import { audit } from '../lib/audit.js';
import { config } from '../config.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';

export const tenantRouter = Router();
const staff = requireRole('admin', 'collaborator');
const admin = requireRole('admin');
const uuid = z.string().uuid();
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

// --- Paramètres & personnalisation ------------------------------------------
tenantRouter.get('/', staff, ah(async (req, res) => {
  const data = await dbFor(req, async (db) => {
    const t = (await db.query('SELECT id, slug, name, status, branding, settings, contact, created_at FROM tenants WHERE id = $1', [req.auth!.tenantId])).rows[0];
    return { ...t, entitlements: await entitlements(db, req.auth!.tenantId!), usage: await usageSnapshot(db, req.auth!.tenantId!) };
  });
  res.json(data);
}));

const brandingSchema = z.object({
  display_name: z.string().trim().max(120).optional(),
  logo_data_url: z.string().max(300_000).regex(/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/).nullable().optional(),
  primary_color: hexColor.optional(),
  accent_color: hexColor.optional(),
  welcome_message: z.record(z.enum(['fr', 'en', 'ar']), z.string().max(600)).optional(),
  login_message: z.record(z.enum(['fr', 'en', 'ar']), z.string().max(400)).optional(),
  white_label: z.boolean().optional(),
});
const settingsSchema = z.object({
  languages: z.array(z.enum(['fr', 'en', 'ar'])).min(1).optional(),
  default_language: z.enum(['fr', 'en', 'ar']).optional(),
  collaborators_see_all: z.boolean().optional(),
  allowed_modes: z.array(z.enum(['text', 'voice', 'avatar'])).min(1).optional(),
  default_level: z.enum(['beginner', 'intermediate', 'advanced', 'expert']).optional(),
  interview_language: z.literal('fr').optional(),
  pedagogical_notes: z.string().max(2000).optional(),
  data_retention_days: z.number().int().min(30).max(3650).nullable().optional(),
});

tenantRouter.patch('/', admin, ah(async (req, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(2).max(160).optional(),
    branding: brandingSchema.optional(),
    settings: settingsSchema.optional(),
    contact: z.object({ email: z.string().email().optional(), phone: z.string().max(40).optional(), address: z.string().max(300).optional(), website: z.string().url().optional() }).optional(),
  }), req.body);
  await dbFor(req, async (db) => {
    if (b.branding?.white_label) await assertFeature(db, req.auth!.tenantId!, 'white_label');
    await db.query(
      `UPDATE tenants SET name = coalesce($2, name),
         branding = branding || coalesce($3::jsonb, '{}'::jsonb),
         settings = settings || coalesce($4::jsonb, '{}'::jsonb),
         contact  = contact  || coalesce($5::jsonb, '{}'::jsonb)
       WHERE id = $1`,
      [req.auth!.tenantId, b.name ?? null, b.branding ?? null, b.settings ?? null, b.contact ?? null]);
    await audit(db, req.auth!.tenantId, req.auth!.userId, 'tenant.updated', undefined, { keys: Object.keys(b) });
  });
  res.json({ ok: true });
}));

// --- Membres ---------------------------------------------------------------
tenantRouter.get('/members', staff, ah(async (req, res) => {
  const q = parse(z.object({ role: z.enum(['admin', 'collaborator', 'student']).optional(), search: z.string().max(100).optional() }), req.query);
  const rows = await dbFor(req, async (db) => (await db.query(
    `SELECT m.user_id, m.role, m.status, m.created_at, u.email, u.display_name, u.last_login_at,
            (SELECT count(*) FROM simulations s WHERE s.student_user_id = m.user_id AND s.tenant_id = m.tenant_id)::int AS simulations,
            (SELECT round(avg(e.overall_score)) FROM evaluations e WHERE e.student_user_id = m.user_id AND e.tenant_id = m.tenant_id AND e.status='ready')::int AS avg_score,
            (SELECT array_agg(c.coach_user_id) FROM coach_students c WHERE c.tenant_id = m.tenant_id AND c.student_user_id = m.user_id) AS coaches,
            can_access_student(m.tenant_id, m.user_id) AS can_view
       FROM memberships m JOIN users u ON u.id = m.user_id
      WHERE m.tenant_id = $1 AND ($2::text IS NULL OR m.role = $2)
        AND ($3::text IS NULL OR u.email ILIKE '%'||$3||'%' OR u.display_name ILIKE '%'||$3||'%')
      ORDER BY m.role, u.display_name`, [req.auth!.tenantId, q.role ?? null, q.search ?? null])).rows);
  // Les collaborateurs ne voient pas les statistiques des étudiants qu'ils ne suivent pas
  res.json(rows.map((r) => (r.can_view ? r : { ...r, simulations: null, avg_score: null })));
}));

tenantRouter.patch('/members/:userId', staff, ah(async (req, res) => {
  const userId = parse(uuid, req.params.userId);
  const b = parse(z.object({ status: z.enum(['active', 'disabled']).optional(), role: z.enum(['admin', 'collaborator', 'student']).optional() }), req.body);
  if (userId === req.auth!.userId) throw badRequest('cannot_modify_self');
  if (b.role && req.auth!.role !== 'admin') throw forbidden();
  await dbFor(req, async (db) => {
    const m = (await db.query('SELECT role FROM memberships WHERE tenant_id = $1 AND user_id = $2', [req.auth!.tenantId, userId])).rows[0];
    if (!m) throw notFound();
    if (req.auth!.role === 'collaborator' && m.role !== 'student') throw forbidden();
    if (b.status === 'active') await assertSeat(db, req.auth!.tenantId!, (b.role ?? m.role));
    const r = await db.query('UPDATE memberships SET status = coalesce($3, status), role = coalesce($4, role) WHERE tenant_id = $1 AND user_id = $2',
      [req.auth!.tenantId, userId, b.status ?? null, b.role ?? null]);
    if (!r.rowCount) throw forbidden();
    if (b.status === 'disabled') await db.query(`SELECT 1`); // les sessions restent mais le rôle n'est plus résolu
    await audit(db, req.auth!.tenantId, req.auth!.userId, 'member.updated', userId, b);
  });
  res.json({ ok: true });
}));

/** Retire un membre de l'établissement (le compte utilisateur global est conservé). */
tenantRouter.delete('/members/:userId', admin, ah(async (req, res) => {
  const userId = parse(uuid, req.params.userId);
  if (userId === req.auth!.userId) throw badRequest('cannot_modify_self');
  await dbFor(req, async (db) => {
    const r = await db.query('DELETE FROM memberships WHERE tenant_id = $1 AND user_id = $2', [req.auth!.tenantId, userId]);
    if (!r.rowCount) throw notFound();
    await audit(db, req.auth!.tenantId, req.auth!.userId, 'member.removed', userId);
  });
  res.json({ ok: true });
}));

tenantRouter.put('/members/:userId/coaches', admin, ah(async (req, res) => {
  const userId = parse(uuid, req.params.userId);
  const { coaches } = parse(z.object({ coaches: z.array(uuid).max(50) }), req.body);
  await dbFor(req, async (db) => {
    await db.query('DELETE FROM coach_students WHERE tenant_id = $1 AND student_user_id = $2', [req.auth!.tenantId, userId]);
    for (const c of coaches) {
      const ok = (await db.query(`SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND role IN ('admin','collaborator')`, [req.auth!.tenantId, c])).rowCount;
      if (!ok) throw badRequest('invalid_coach');
      await db.query('INSERT INTO coach_students (tenant_id, coach_user_id, student_user_id) VALUES ($1,$2,$3)', [req.auth!.tenantId, c, userId]);
    }
  });
  res.json({ ok: true });
}));

// --- Invitations -----------------------------------------------------------
tenantRouter.get('/invitations', staff, ah(async (req, res) => {
  const rows = await dbFor(req, async (db) => (await db.query(
    `SELECT id, email, role, expires_at, accepted_at, revoked_at, created_at FROM invitations
      WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 500`, [req.auth!.tenantId])).rows);
  res.json(rows);
}));

tenantRouter.post('/invitations', staff, ah(async (req, res) => {
  const b = parse(z.object({
    invitations: z.array(z.object({ email: z.string().email().max(254), role: z.enum(['admin', 'collaborator', 'student']) })).min(1).max(200),
  }), req.body);
  const isAdmin = req.auth!.role === 'admin';
  if (!isAdmin && b.invitations.some((i) => i.role !== 'student')) throw forbidden('collaborators_invite_students_only');

  const results = await dbFor(req, async (db) => {
    const t = (await db.query('SELECT name FROM tenants WHERE id = $1', [req.auth!.tenantId])).rows[0];
    const out: { email: string; role: string; link: string; delivered: boolean }[] = [];
    for (const inv of b.invitations) {
      const email = inv.email.toLowerCase();
      const already = await db.query(
        `SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = $1 AND u.email = $2`, [req.auth!.tenantId, email]);
      if (already.rowCount) { out.push({ email, role: inv.role, link: '', delivered: false }); continue; }
      await assertSeat(db, req.auth!.tenantId!, inv.role);
      await db.query(`UPDATE invitations SET revoked_at = now() WHERE tenant_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL`, [req.auth!.tenantId, email]);
      const token = newToken();
      await db.query(
        `INSERT INTO invitations (tenant_id, email, role, token_hash, invited_by, coach_user_id, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6, now() + interval '14 days')`,
        [req.auth!.tenantId, email, inv.role, sha256(token), req.auth!.userId, req.auth!.role === 'collaborator' ? req.auth!.userId : null]);
      const link = `${config.PUBLIC_URL}/invite/${token}`;
      const delivered = await sendMail(email, `Invitation – ${t.name} sur FoSyCo Campus AI`,
        `Bonjour,\n\n${t.name} vous invite à rejoindre son espace FoSyCo Campus AI pour préparer votre entretien.\n\nCréez votre compte ici (lien valable 14 jours) :\n${link}\n\nFoSyCo Campus AI – Prepare with confidence. Present your future.`);
      out.push({ email, role: inv.role, link, delivered });
    }
    await audit(db, req.auth!.tenantId, req.auth!.userId, 'invitations.created', undefined, { count: out.length });
    return out;
  });
  res.status(201).json({ mailEnabled: mailEnabled(), results: results.map((r) => ({ ...r, skipped: r.link === '' })) });
}));

tenantRouter.delete('/invitations/:id', staff, ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await dbFor(req, async (db) => {
    const r = await db.query('UPDATE invitations SET revoked_at = now() WHERE id = $1 AND tenant_id = $2 AND accepted_at IS NULL', [id, req.auth!.tenantId]);
    if (!r.rowCount) throw notFound();
  });
  res.json({ ok: true });
}));

// --- Journal d'audit -------------------------------------------------------
tenantRouter.get('/audit', admin, ah(async (req, res) => {
  const rows = await dbFor(req, async (db) => (await db.query(
    `SELECT a.action, a.target, a.meta, a.created_at, u.display_name AS actor FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id WHERE a.tenant_id = $1 ORDER BY a.created_at DESC LIMIT 200`, [req.auth!.tenantId])).rows);
  res.json(rows);
}));
