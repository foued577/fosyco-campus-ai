import { Router } from 'express';
import { z } from 'zod';
import { withAnon, withDb } from '../db/pool.js';
import { ah, parse } from '../lib/http.js';
import { sha256, hashPassword, passwordSchemaRules } from '../auth/crypto.js';
import { notFound } from '../lib/errors.js';
import { openSession } from './auth.js';

export const publicRouter = Router();

publicRouter.get('/plans', ah(async (_req, res) => {
  const rows = (await withAnon((db) => db.query('SELECT code, name, description, limits, features FROM plans WHERE is_active ORDER BY sort_order'))).rows;
  res.json(rows);
}));

publicRouter.get('/tenants/:slug/branding', ah(async (req, res) => {
  const slug = parse(z.string().regex(/^[a-z0-9-]{3,50}$/), req.params.slug);
  const r = (await withAnon((db) => db.query('SELECT * FROM public_tenant_branding($1)', [slug]))).rows[0];
  if (!r) throw notFound();
  res.json({ name: r.name, slug: r.slug, branding: r.branding, languages: r.languages });
}));

publicRouter.post('/sales-requests', ah(async (req, res) => {
  const b = parse(z.object({
    kind: z.enum(['demo', 'account', 'other']),
    organization: z.string().trim().min(2).max(160),
    contact_name: z.string().trim().min(2).max(120),
    email: z.string().email().max(254),
    phone: z.string().trim().max(40).optional().nullable(),
    country: z.string().trim().max(80).optional().nullable(),
    students_estimate: z.coerce.number().int().min(0).max(1_000_000).optional().nullable(),
    message: z.string().trim().max(3000).default(''),
    website: z.string().max(0).optional(), // pot de miel anti-robots : doit rester vide
  }), req.body);
  await withAnon((db) => db.query('SELECT public_create_sales_request($1,$2,$3,$4,$5,$6,$7,$8)',
    [b.kind, b.organization, b.contact_name, b.email.toLowerCase(), b.phone ?? null, b.country ?? null, b.students_estimate ?? null, b.message]));
  res.status(201).json({ ok: true });
}));

publicRouter.get('/resources', ah(async (_req, res) => {
  const rows = (await withAnon((db) => db.query(
    `SELECT id, kind, title, url, body, country FROM resources WHERE tenant_id IS NULL AND is_published ORDER BY kind, title`))).rows;
  res.json(rows);
}));

// --- Invitations -----------------------------------------------------------
publicRouter.get('/invitations/:token', ah(async (req, res) => {
  const token = parse(z.string().min(20).max(100), req.params.token);
  const r = (await withAnon((db) => db.query('SELECT * FROM invite_peek($1)', [sha256(token)]))).rows[0];
  if (!r) throw notFound('invitation_invalid');
  res.json({ email: r.email, role: r.role, tenant: { name: r.tenant_name, branding: r.tenant_branding }, userExists: r.user_exists });
}));

publicRouter.post('/invitations/:token/accept', ah(async (req, res) => {
  const token = parse(z.string().min(20).max(100), req.params.token);
  const b = parse(z.object({
    display_name: z.string().trim().min(1).max(80).optional(),
    password: z.string().min(passwordSchemaRules.min).max(passwordSchemaRules.max).optional(),
    locale: z.enum(['fr', 'en', 'ar']).optional(),
    accept_privacy: z.literal(true),
  }), req.body);
  const pwHash = b.password ? await hashPassword(b.password) : null;
  const r = await withDb({ userId: req.auth?.userId ?? null }, async (db) => {
    const row = (await db.query('SELECT * FROM invite_accept($1,$2,$3,$4,$5)',
      [sha256(token), b.display_name ?? 'Utilisateur', pwHash, b.locale ?? 'fr', req.auth?.userId ?? null])).rows[0];
    return row;
  });
  await withDb({ userId: r.user_id, tenantId: r.tenant_id, role: r.role }, (db) =>
    db.query(`INSERT INTO consents (user_id, tenant_id, kind, granted) VALUES ($1,$2,'privacy_policy',true)`, [r.user_id, r.tenant_id]));
  // Si l'utilisateur est déjà connecté, on bascule sa session sur ce nouvel établissement
  if (req.auth) {
    await withDb({ userId: req.auth.userId }, (db) => db.query('UPDATE sessions SET tenant_id = $1 WHERE id = $2', [r.tenant_id, req.auth!.sessionId]));
  } else if (pwHash) {
    // Nouveau compte créé à l'instant avec son mot de passe : connexion directe
    await openSession(res, req, r.user_id, r.tenant_id);
  }
  res.json({ ok: true, role: r.role, needsLogin: !req.auth && !pwHash });
}));
