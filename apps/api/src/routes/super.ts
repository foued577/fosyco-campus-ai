import { Router } from 'express';
import { z } from 'zod';
import { ah, parse } from '../lib/http.js';
import { requireSuper, dbSuper } from '../auth/middleware.js';
import { newToken, sha256 } from '../auth/crypto.js';
import { entitlements, usageSnapshot } from '../lib/quotas.js';
import { sendMail, mailEnabled } from '../lib/mailer.js';
import { audit } from '../lib/audit.js';
import { config } from '../config.js';
import { notFound, badRequest } from '../lib/errors.js';

/** Administration centrale FoSyCo. Toutes les routes exigent le statut Super Admin. */
export const superRouter = Router();
superRouter.use(requireSuper);
const uuid = z.string().uuid();
const limitsSchema = z.object({
  max_students: z.number().int().min(0).nullable().optional(),
  max_staff: z.number().int().min(0).nullable().optional(),
  monthly_simulations: z.number().int().min(0).nullable().optional(),
});
const featuresSchema = z.record(z.enum(['text_mode', 'voice_mode', 'avatar_mode', 'custom_scenarios', 'white_label', 'analytics_export']), z.boolean());

// --- Statistiques globales -------------------------------------------------
superRouter.get('/stats', ah(async (req, res) => {
  const data = await dbSuper(req, async (db) => {
    const totals = (await db.query(`SELECT
      (SELECT count(*) FROM tenants)::int AS tenants,
      (SELECT count(*) FROM tenants WHERE status='active')::int AS active_tenants,
      (SELECT count(*) FROM users)::int AS users,
      (SELECT count(*) FROM memberships WHERE role='student' AND status='active')::int AS students,
      (SELECT count(*) FROM simulations)::int AS simulations,
      (SELECT count(*) FROM simulations WHERE started_at >= date_trunc('month', now()))::int AS simulations_this_month,
      (SELECT count(*) FROM evaluations WHERE status='ready')::int AS evaluations,
      (SELECT round(avg(overall_score))::int FROM evaluations WHERE status='ready') AS avg_score,
      (SELECT count(*) FROM sales_requests WHERE status='new')::int AS new_sales_requests`)).rows[0];
    const monthly = (await db.query(`SELECT to_char(date_trunc('month', started_at), 'YYYY-MM') AS month, count(*)::int AS simulations
        FROM simulations WHERE started_at >= date_trunc('month', now()) - interval '11 months' GROUP BY 1 ORDER BY 1`)).rows;
    const usage = (await db.query(`SELECT kind, coalesce(sum(quantity),0)::float AS quantity FROM usage_events
        WHERE created_at >= date_trunc('month', now()) GROUP BY kind`)).rows;
    return { totals, monthly, usage };
  });
  res.json(data);
}));

// --- Établissements --------------------------------------------------------
superRouter.get('/tenants', ah(async (req, res) => {
  const rows = await dbSuper(req, async (db) => (await db.query(
    `SELECT t.id, t.slug, t.name, t.status, t.created_at, p.code AS plan,
            (SELECT count(*) FROM memberships m WHERE m.tenant_id=t.id AND m.role='student' AND m.status='active')::int AS students,
            (SELECT count(*) FROM memberships m WHERE m.tenant_id=t.id AND m.role<>'student' AND m.status='active')::int AS staff,
            (SELECT count(*) FROM simulations s WHERE s.tenant_id=t.id AND s.started_at >= date_trunc('month', now()))::int AS simulations_this_month
       FROM tenants t LEFT JOIN plans p ON p.id = t.plan_id ORDER BY t.created_at DESC`)).rows);
  res.json(rows);
}));

superRouter.get('/tenants/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = await dbSuper(req, async (db) => {
    const t = (await db.query('SELECT * FROM tenants WHERE id = $1', [id])).rows[0];
    if (!t) throw notFound();
    const licenses = (await db.query('SELECT l.*, p.code AS plan FROM licenses l JOIN plans p ON p.id = l.plan_id WHERE tenant_id = $1 ORDER BY starts_at DESC', [id])).rows;
    const admins = (await db.query(`SELECT u.id, u.email, u.display_name, m.role, m.status FROM memberships m JOIN users u ON u.id=m.user_id
        WHERE m.tenant_id = $1 AND m.role IN ('admin','collaborator') ORDER BY m.role`, [id])).rows;
    const invitations = (await db.query(`SELECT id, email, role, expires_at, accepted_at, revoked_at FROM invitations WHERE tenant_id=$1 AND role='admin' ORDER BY created_at DESC LIMIT 20`, [id])).rows;
    return { ...t, licenses, admins, invitations, entitlements: await entitlements(db, id), usage: await usageSnapshot(db, id) };
  });
  res.json(data);
}));

const tenantCreate = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/),
  plan_code: z.enum(['starter', 'professional', 'enterprise']),
  admin_email: z.string().email().max(254),
  license_ends_at: z.string().date().optional().nullable(),
  sales_request_id: uuid.optional(),
});

superRouter.post('/tenants', ah(async (req, res) => {
  const b = parse(tenantCreate, req.body);
  const token = newToken();
  const out = await dbSuper(req, async (db) => {
    const plan = (await db.query('SELECT id FROM plans WHERE code = $1', [b.plan_code])).rows[0];
    const t = (await db.query(
      `INSERT INTO tenants (name, slug, plan_id, settings) VALUES ($1,$2,$3,'{"languages":["fr","en","ar"],"default_language":"fr","allowed_modes":["text","voice","avatar"]}') RETURNING id`,
      [b.name, b.slug, plan.id])).rows[0];
    await db.query('INSERT INTO licenses (tenant_id, plan_id, starts_at, ends_at) VALUES ($1,$2,current_date,$3)', [t.id, plan.id, b.license_ends_at ?? null]);
    await db.query(`INSERT INTO invitations (tenant_id, email, role, token_hash, invited_by, expires_at) VALUES ($1,$2,'admin',$3,$4, now() + interval '14 days')`,
      [t.id, b.admin_email.toLowerCase(), sha256(token), req.auth!.userId]);
    if (b.sales_request_id) await db.query(`UPDATE sales_requests SET tenant_id=$1, status='won', updated_at=now() WHERE id=$2`, [t.id, b.sales_request_id]);
    await audit(db, t.id, req.auth!.userId, 'tenant.created', t.id, { plan: b.plan_code });
    return t;
  });
  const link = `${config.PUBLIC_URL}/invite/${token}`;
  const delivered = await sendMail(b.admin_email, `Votre espace FoSyCo Campus AI – ${b.name}`,
    `Bonjour,\n\nL'espace « ${b.name} » a été créé sur FoSyCo Campus AI. Vous en êtes l'administrateur.\n\nActivez votre accès (lien valable 14 jours) :\n${link}\n\nFoSyCo – Foued & Sylvie`);
  res.status(201).json({ id: out.id, admin_invite_link: link, delivered, mailEnabled: mailEnabled() });
}));

superRouter.patch('/tenants/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({
    name: z.string().trim().min(2).max(160).optional(),
    status: z.enum(['active', 'suspended']).optional(),
    plan_code: z.enum(['starter', 'professional', 'enterprise']).optional(),
    quota_overrides: limitsSchema.optional(),
    feature_overrides: featuresSchema.optional(),
  }), req.body);
  await dbSuper(req, async (db) => {
    const planId = b.plan_code ? (await db.query('SELECT id FROM plans WHERE code=$1', [b.plan_code])).rows[0].id : null;
    const r = await db.query(
      `UPDATE tenants SET name = coalesce($2,name), status = coalesce($3,status), plan_id = coalesce($4,plan_id),
         quota_overrides = coalesce($5::jsonb, quota_overrides), feature_overrides = coalesce($6::jsonb, feature_overrides) WHERE id = $1`,
      [id, b.name ?? null, b.status ?? null, planId, b.quota_overrides ?? null, b.feature_overrides ?? null]);
    if (!r.rowCount) throw notFound();
    await audit(db, id, req.auth!.userId, 'tenant.updated_by_fosyco', id, b);
  });
  res.json({ ok: true });
}));

superRouter.delete('/tenants/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { confirm_slug } = parse(z.object({ confirm_slug: z.string() }), req.body);
  await dbSuper(req, async (db) => {
    const t = (await db.query('SELECT slug FROM tenants WHERE id=$1', [id])).rows[0];
    if (!t) throw notFound();
    if (t.slug !== confirm_slug) throw badRequest('confirmation_mismatch');
    await db.query('DELETE FROM tenants WHERE id = $1', [id]);
    await audit(db, null, req.auth!.userId, 'tenant.deleted', id, { slug: t.slug });
  });
  res.json({ ok: true });
}));

superRouter.post('/tenants/:id/admin-invitation', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const { email } = parse(z.object({ email: z.string().email() }), req.body);
  const token = newToken();
  await dbSuper(req, (db) => db.query(`INSERT INTO invitations (tenant_id, email, role, token_hash, invited_by, expires_at) VALUES ($1,$2,'admin',$3,$4, now() + interval '14 days')`,
    [id, email.toLowerCase(), sha256(token), req.auth!.userId]));
  const link = `${config.PUBLIC_URL}/invite/${token}`;
  const delivered = await sendMail(email, 'Invitation administrateur – FoSyCo Campus AI', `Activez votre accès administrateur :\n${link}`);
  res.status(201).json({ link, delivered });
}));

// --- Licences --------------------------------------------------------------
superRouter.post('/tenants/:id/licenses', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({
    plan_code: z.enum(['starter', 'professional', 'enterprise']), starts_at: z.string().date(),
    ends_at: z.string().date().nullable().optional(), seats: z.number().int().min(1).nullable().optional(), notes: z.string().max(1000).default(''),
  }), req.body);
  await dbSuper(req, async (db) => {
    const plan = (await db.query('SELECT id FROM plans WHERE code=$1', [b.plan_code])).rows[0];
    await db.query(`UPDATE licenses SET status='expired' WHERE tenant_id=$1 AND status='active'`, [id]);
    await db.query('INSERT INTO licenses (tenant_id, plan_id, starts_at, ends_at, seats, notes) VALUES ($1,$2,$3,$4,$5,$6)',
      [id, plan.id, b.starts_at, b.ends_at ?? null, b.seats ?? null, b.notes]);
    await db.query('UPDATE tenants SET plan_id=$2 WHERE id=$1', [id, plan.id]);
    await audit(db, id, req.auth!.userId, 'license.created', id, b);
  });
  res.status(201).json({ ok: true });
}));

// --- Offres ----------------------------------------------------------------
superRouter.get('/plans', ah(async (req, res) => {
  res.json(await dbSuper(req, async (db) => (await db.query('SELECT * FROM plans ORDER BY sort_order')).rows));
}));
superRouter.patch('/plans/:code', ah(async (req, res) => {
  const code = parse(z.enum(['starter', 'professional', 'enterprise']), req.params.code);
  const b = parse(z.object({
    name: z.string().max(60).optional(), description: z.string().max(500).optional(),
    limits: limitsSchema.optional(), features: featuresSchema.optional(), is_active: z.boolean().optional(),
  }), req.body);
  await dbSuper(req, (db) => db.query(
    `UPDATE plans SET name=coalesce($2,name), description=coalesce($3,description), limits=coalesce($4::jsonb,limits),
       features=coalesce($5::jsonb,features), is_active=coalesce($6,is_active), updated_at=now() WHERE code=$1`,
    [code, b.name ?? null, b.description ?? null, b.limits ?? null, b.features ?? null, b.is_active ?? null]));
  res.json({ ok: true });
}));

// --- Utilisateurs ----------------------------------------------------------
superRouter.get('/users', ah(async (req, res) => {
  const { search } = parse(z.object({ search: z.string().max(100).optional() }), req.query);
  const rows = await dbSuper(req, async (db) => (await db.query(
    `SELECT u.id, u.email, u.display_name, u.status, u.is_super_admin, u.created_at, u.last_login_at,
            coalesce(json_agg(json_build_object('tenant', t.name, 'role', m.role, 'status', m.status)) FILTER (WHERE m.id IS NOT NULL), '[]') AS memberships
       FROM users u LEFT JOIN memberships m ON m.user_id = u.id LEFT JOIN tenants t ON t.id = m.tenant_id
      WHERE $1::text IS NULL OR u.email ILIKE '%'||$1||'%' OR u.display_name ILIKE '%'||$1||'%'
      GROUP BY u.id ORDER BY u.created_at DESC LIMIT 300`, [search ?? null])).rows);
  res.json(rows);
}));
superRouter.patch('/users/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({ status: z.enum(['active', 'disabled']) }), req.body);
  if (id === req.auth!.userId) throw badRequest('cannot_modify_self');
  await dbSuper(req, async (db) => {
    await db.query('UPDATE users SET status=$2 WHERE id=$1', [id, b.status]);
    if (b.status === 'disabled') await db.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [id]);
    await audit(db, null, req.auth!.userId, 'user.status', id, b);
  });
  res.json({ ok: true });
}));
superRouter.delete('/users/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await dbSuper(req, (db) => db.query('SELECT account_delete($1)', [id]));
  res.json({ ok: true });
}));

// --- Demandes commerciales -------------------------------------------------
superRouter.get('/sales-requests', ah(async (req, res) => {
  res.json(await dbSuper(req, async (db) => (await db.query('SELECT * FROM sales_requests ORDER BY created_at DESC LIMIT 500')).rows));
}));
superRouter.patch('/sales-requests/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({ status: z.enum(['new', 'contacted', 'won', 'lost', 'archived']).optional(), internal_notes: z.string().max(5000).optional() }), req.body);
  await dbSuper(req, (db) => db.query('UPDATE sales_requests SET status=coalesce($2,status), internal_notes=coalesce($3,internal_notes), updated_at=now() WHERE id=$1',
    [id, b.status ?? null, b.internal_notes ?? null]));
  res.json({ ok: true });
}));

// --- Bibliothèque globale (ressources officielles et pédagogiques) ---------
superRouter.post('/resources', ah(async (req, res) => {
  const b = parse(z.object({ kind: z.enum(['official', 'pedagogical']), title: z.string().min(2).max(200), url: z.string().url().nullable().optional(), body: z.string().max(8000), country: z.string().max(2).nullable().optional() }), req.body);
  await dbSuper(req, (db) => db.query('INSERT INTO resources (tenant_id, kind, title, url, body, country) VALUES (NULL,$1,$2,$3,$4,$5)', [b.kind, b.title, b.url ?? null, b.body, b.country ?? null]));
  res.status(201).json({ ok: true });
}));
superRouter.delete('/resources/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await dbSuper(req, (db) => db.query('DELETE FROM resources WHERE id=$1 AND tenant_id IS NULL', [id]));
  res.json({ ok: true });
}));

superRouter.get('/audit', ah(async (req, res) => {
  res.json(await dbSuper(req, async (db) => (await db.query(
    `SELECT a.*, t.name AS tenant, u.email AS actor FROM audit_logs a LEFT JOIN tenants t ON t.id=a.tenant_id LEFT JOIN users u ON u.id=a.actor_user_id
      ORDER BY a.created_at DESC LIMIT 300`)).rows));
}));
