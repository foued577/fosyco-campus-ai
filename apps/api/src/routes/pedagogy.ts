import { Router } from 'express';
import { z } from 'zod';
import { ah, parse } from '../lib/http.js';
import { requireRole, dbFor } from '../auth/middleware.js';
import { assertFeature } from '../lib/quotas.js';
import { recommendationsFor } from '../lib/recommendations.js';
import { audit } from '../lib/audit.js';
import { notFound, forbidden } from '../lib/errors.js';

export const pedagogyRouter = Router();
const member = requireRole('admin', 'collaborator', 'student');
const staff = requireRole('admin', 'collaborator');
const admin = requireRole('admin');
const uuid = z.string().uuid();
const level = z.enum(['beginner', 'intermediate', 'advanced', 'expert']);
const i18n = z.object({ fr: z.string().trim().min(2).max(160), en: z.string().max(160).optional().default(''), ar: z.string().max(160).optional().default('') });

// --- Scénarios ---------------------------------------------------------------
pedagogyRouter.get('/scenarios', member, ah(async (req, res) => {
  const all = req.auth!.role !== 'student' && req.query.all === '1';
  const rows = await dbFor(req, async (db) => (await db.query(
    `SELECT id, tenant_id IS NULL AS is_global, code, category, title, description, objectives, focus_topics, default_level, max_questions, is_active,
            ${req.auth!.role === 'student' ? "''" : 'interviewer_guidance'} AS interviewer_guidance
       FROM scenarios WHERE (is_active OR $1) ORDER BY tenant_id NULLS FIRST, created_at`, [all])).rows);
  res.json(rows);
}));

const scenarioBody = z.object({
  title: i18n, description: z.object({ fr: z.string().max(600), en: z.string().max(600).optional().default(''), ar: z.string().max(600).optional().default('') }),
  objectives: z.array(z.string().trim().min(1).max(200)).max(10).default([]),
  focus_topics: z.array(z.string().trim().min(1).max(100)).min(1).max(15),
  interviewer_guidance: z.string().trim().min(10).max(2000),
  default_level: level, max_questions: z.number().int().min(3).max(40), is_active: z.boolean().default(true),
});

pedagogyRouter.post('/scenarios', staff, ah(async (req, res) => {
  const b = parse(scenarioBody, req.body);
  const row = await dbFor(req, async (db) => {
    await assertFeature(db, req.auth!.tenantId!, 'custom_scenarios');
    const code = `custom-${Date.now().toString(36)}`;
    const r = (await db.query(
      `INSERT INTO scenarios (tenant_id, code, category, title, description, objectives, focus_topics, interviewer_guidance, default_level, max_questions, is_active, created_by)
       VALUES ($1,$2,'custom',$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [req.auth!.tenantId, code, b.title, b.description, b.objectives, b.focus_topics, b.interviewer_guidance, b.default_level, b.max_questions, b.is_active, req.auth!.userId])).rows[0];
    await audit(db, req.auth!.tenantId, req.auth!.userId, 'scenario.created', r.id);
    return r;
  });
  res.status(201).json(row);
}));

pedagogyRouter.put('/scenarios/:id', staff, ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(scenarioBody, req.body);
  await dbFor(req, async (db) => {
    const r = await db.query(
      `UPDATE scenarios SET title=$2, description=$3, objectives=$4, focus_topics=$5, interviewer_guidance=$6, default_level=$7, max_questions=$8, is_active=$9, updated_at=now()
        WHERE id=$1 AND tenant_id=$10`,
      [id, b.title, b.description, b.objectives, b.focus_topics, b.interviewer_guidance, b.default_level, b.max_questions, b.is_active, req.auth!.tenantId]);
    if (!r.rowCount) throw notFound(); // les scénarios FoSyCo globaux ne sont pas modifiables par un établissement
  });
  res.json({ ok: true });
}));

pedagogyRouter.delete('/scenarios/:id', staff, ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await dbFor(req, async (db) => {
    const used = (await db.query('SELECT 1 FROM simulations WHERE scenario_id=$1 LIMIT 1', [id])).rowCount;
    const r = used
      ? await db.query('UPDATE scenarios SET is_active=false WHERE id=$1 AND tenant_id=$2', [id, req.auth!.tenantId])
      : await db.query('DELETE FROM scenarios WHERE id=$1 AND tenant_id=$2', [id, req.auth!.tenantId]);
    if (!r.rowCount) throw notFound();
  });
  res.json({ ok: true });
}));

// --- Attributions --------------------------------------------------------------
pedagogyRouter.get('/assignments', staff, ah(async (req, res) => {
  const rows = await dbFor(req, async (db) => (await db.query(
    `SELECT a.*, sc.title, u.display_name AS student_name, u.email AS student_email
       FROM assignments a JOIN scenarios sc ON sc.id=a.scenario_id JOIN users u ON u.id=a.student_user_id
      WHERE a.tenant_id=$1 ORDER BY a.created_at DESC LIMIT 500`, [req.auth!.tenantId])).rows);
  res.json(rows);
}));

pedagogyRouter.post('/assignments', staff, ah(async (req, res) => {
  const b = parse(z.object({ scenario_id: uuid, student_ids: z.array(uuid).min(1).max(500), level, due_at: z.string().date().nullable().optional(), note: z.string().max(1000).default('') }), req.body);
  const n = await dbFor(req, async (db) => {
    if (!(await db.query('SELECT 1 FROM scenarios WHERE id=$1 AND is_active', [b.scenario_id])).rowCount) throw notFound('scenario_not_found');
    let count = 0;
    for (const sid of b.student_ids) {
      const ok = (await db.query(`SELECT can_access_student($1,$2) AND EXISTS (SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND role='student' AND status='active') AS ok`,
        [req.auth!.tenantId, sid])).rows[0].ok;
      if (!ok) throw forbidden('student_not_accessible');
      await db.query('INSERT INTO assignments (tenant_id, scenario_id, student_user_id, level, assigned_by, due_at, note) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [req.auth!.tenantId, b.scenario_id, sid, b.level, req.auth!.userId, b.due_at ?? null, b.note]);
      count++;
    }
    await audit(db, req.auth!.tenantId, req.auth!.userId, 'assignments.created', b.scenario_id, { count });
    return count;
  });
  res.status(201).json({ created: n });
}));

pedagogyRouter.patch('/assignments/:id', staff, ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({ status: z.enum(['open', 'done', 'cancelled']) }), req.body);
  await dbFor(req, async (db) => { if (!(await db.query('UPDATE assignments SET status=$2 WHERE id=$1 AND tenant_id=$3', [id, b.status, req.auth!.tenantId])).rowCount) throw notFound(); });
  res.json({ ok: true });
}));

// --- Suivi d'un étudiant (personnel autorisé uniquement, contrôlé par la RLS) ---------
pedagogyRouter.get('/students/:id', staff, ah(async (req, res) => {
  const sid = parse(uuid, req.params.id);
  const data = await dbFor(req, async (db) => {
    const ok = (await db.query('SELECT can_access_student($1,$2) AS ok', [req.auth!.tenantId, sid])).rows[0].ok;
    if (!ok) throw forbidden('student_not_accessible');
    const user = (await db.query(`SELECT u.id, u.display_name, u.email, m.status, m.created_at FROM users u JOIN memberships m ON m.user_id=u.id AND m.tenant_id=$2 WHERE u.id=$1`, [sid, req.auth!.tenantId])).rows[0];
    if (!user) throw notFound();
    const profile = (await db.query('SELECT data, completed, updated_at FROM student_profiles WHERE user_id=$1', [sid])).rows[0] ?? null;
    const simulations = (await db.query(
      `SELECT s.id, s.status, s.mode, s.level, s.started_at, s.ended_at, sc.title, e.overall_score, e.status AS evaluation_status
         FROM simulations s JOIN scenarios sc ON sc.id=s.scenario_id LEFT JOIN evaluations e ON e.simulation_id=s.id
        WHERE s.student_user_id=$1 AND s.tenant_id=$2 ORDER BY s.started_at DESC`, [sid, req.auth!.tenantId])).rows;
    const byCriterion = (await db.query(
      `SELECT c->>'key' AS key, c->>'label' AS label, round(avg((c->>'score')::numeric))::int AS avg, count(*)::int AS n
         FROM evaluations e, jsonb_array_elements(e.criteria) c
        WHERE e.student_user_id=$1 AND e.tenant_id=$2 AND e.status='ready' AND (c->>'assessed')::boolean GROUP BY 1,2 ORDER BY avg`, [sid, req.auth!.tenantId])).rows;
    const assignments = (await db.query(`SELECT a.*, sc.title FROM assignments a JOIN scenarios sc ON sc.id=a.scenario_id WHERE a.student_user_id=$1 AND a.tenant_id=$2 ORDER BY a.created_at DESC`, [sid, req.auth!.tenantId])).rows;
    const goals = (await db.query('SELECT * FROM goals WHERE student_user_id=$1 AND tenant_id=$2 ORDER BY created_at DESC', [sid, req.auth!.tenantId])).rows;
    return { user, profile, simulations, byCriterion, assignments, goals, recommendations: await recommendationsFor(db, req.auth!.tenantId!, sid) };
  });
  res.json(data);
}));

pedagogyRouter.post('/students/:id/goals', staff, ah(async (req, res) => {
  const sid = parse(uuid, req.params.id);
  const b = parse(z.object({ title: z.string().trim().min(2).max(200), criterion: z.string().max(40).nullable().optional(), target_score: z.number().int().min(0).max(100).nullable().optional() }), req.body);
  const r = await dbFor(req, async (db) => (await db.query(
    'INSERT INTO goals (tenant_id, student_user_id, title, criterion, target_score, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [req.auth!.tenantId, sid, b.title, b.criterion ?? null, b.target_score ?? null, req.auth!.userId])).rows[0]);
  res.status(201).json(r);
}));

// --- Tableau de bord établissement (données réelles, filtrées par période) ---------
pedagogyRouter.get('/stats', staff, ah(async (req, res) => {
  const q = parse(z.object({ from: z.string().date().optional(), to: z.string().date().optional() }), req.query);
  const from = q.from ?? new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const to = q.to ?? new Date().toISOString().slice(0, 10);
  const tid = req.auth!.tenantId!;
  // Pour un collaborateur sans accès global, les agrégats ne portent que sur ses étudiants (RLS)
  const data = await dbFor(req, async (db) => {
    const p = [tid, from, to];
    const totals = (await db.query(
      `SELECT (SELECT count(*) FROM memberships WHERE tenant_id=$1 AND role='student' AND status='active')::int AS students,
              (SELECT count(DISTINCT student_user_id) FROM simulations WHERE tenant_id=$1 AND started_at::date BETWEEN $2 AND $3)::int AS active_students,
              (SELECT count(*) FROM simulations WHERE tenant_id=$1 AND started_at::date BETWEEN $2 AND $3)::int AS simulations,
              (SELECT count(*) FROM simulations WHERE tenant_id=$1 AND status='completed' AND started_at::date BETWEEN $2 AND $3)::int AS completed,
              (SELECT round(avg(overall_score))::int FROM evaluations WHERE tenant_id=$1 AND status='ready' AND created_at::date BETWEEN $2 AND $3) AS avg_score`, p)).rows[0];
    const weekly = (await db.query(
      `SELECT to_char(date_trunc('week', s.started_at), 'YYYY-MM-DD') AS week, count(*)::int AS simulations, round(avg(e.overall_score))::int AS avg_score
         FROM simulations s LEFT JOIN evaluations e ON e.simulation_id=s.id AND e.status='ready'
        WHERE s.tenant_id=$1 AND s.started_at::date BETWEEN $2 AND $3 GROUP BY 1 ORDER BY 1`, p)).rows;
    const scenarios = (await db.query(
      `SELECT sc.title, count(*)::int AS n, round(avg(e.overall_score))::int AS avg_score FROM simulations s JOIN scenarios sc ON sc.id=s.scenario_id
         LEFT JOIN evaluations e ON e.simulation_id=s.id AND e.status='ready'
        WHERE s.tenant_id=$1 AND s.started_at::date BETWEEN $2 AND $3 GROUP BY sc.id, sc.title ORDER BY n DESC`, p)).rows;
    const difficulties = (await db.query(
      `SELECT c->>'key' AS key, c->>'label' AS label, round(avg((c->>'score')::numeric))::int AS avg, count(*)::int AS n
         FROM evaluations e, jsonb_array_elements(e.criteria) c
        WHERE e.tenant_id=$1 AND e.status='ready' AND e.created_at::date BETWEEN $2 AND $3 AND (c->>'assessed')::boolean
        GROUP BY 1,2 ORDER BY avg ASC`, p)).rows;
    const progression = (await db.query(
      `WITH ranked AS (SELECT student_user_id, overall_score, row_number() OVER (PARTITION BY student_user_id ORDER BY created_at) AS rn,
                              count(*) OVER (PARTITION BY student_user_id) AS cnt
                         FROM evaluations WHERE tenant_id=$1 AND status='ready')
       SELECT round(avg(last.overall_score - first.overall_score))::int AS avg_progress, count(*)::int AS students_with_2plus
         FROM ranked first JOIN ranked last ON last.student_user_id=first.student_user_id AND last.rn=last.cnt
        WHERE first.rn=1 AND first.cnt >= 2`, [tid])).rows[0];
    return { period: { from, to }, totals, weekly, scenarios, difficulties, progression };
  });
  res.json(data);
}));

// --- Export des statistiques (CSV, filtré par la RLS : un collaborateur n'exporte que ses étudiants) ---
pedagogyRouter.get('/stats/export.csv', staff, ah(async (req, res) => {
  const rows = await dbFor(req, async (db) => {
    await assertFeature(db, req.auth!.tenantId!, 'analytics_export');
    return (await db.query(
      `SELECT u.display_name, u.email, m.status,
              count(DISTINCT s.id)::int AS simulations,
              count(DISTINCT s.id) FILTER (WHERE s.status='completed')::int AS completed,
              round(avg(e.overall_score))::int AS avg_score,
              (array_agg(e.overall_score ORDER BY e.created_at) FILTER (WHERE e.overall_score IS NOT NULL))[1] AS first_score,
              (array_agg(e.overall_score ORDER BY e.created_at DESC) FILTER (WHERE e.overall_score IS NOT NULL))[1] AS last_score,
              max(s.started_at) AS last_simulation
         FROM memberships m JOIN users u ON u.id = m.user_id
         LEFT JOIN simulations s ON s.student_user_id = m.user_id AND s.tenant_id = m.tenant_id
         LEFT JOIN evaluations e ON e.simulation_id = s.id AND e.status = 'ready'
        WHERE m.tenant_id = $1 AND m.role = 'student' AND can_access_student(m.tenant_id, m.user_id)
        GROUP BY u.id, m.status ORDER BY u.display_name`, [req.auth!.tenantId])).rows;
  });
  const esc = (v: unknown) => { const t = v == null ? '' : v instanceof Date ? v.toISOString() : String(v); return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const header = ['nom', 'email', 'statut', 'simulations', 'terminees', 'score_moyen', 'premier_score', 'dernier_score', 'derniere_simulation'];
  const csv = [header.join(';'), ...rows.map((r) => [r.display_name, r.email, r.status, r.simulations, r.completed, r.avg_score, r.first_score, r.last_score, r.last_simulation].map(esc).join(';'))].join('\r\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="fosyco-statistiques.csv"' }).send('\uFEFF' + csv);
}));

// --- Bibliothèque pédagogique (ressources) -------------------------------------
pedagogyRouter.get('/resources', member, ah(async (req, res) => {
  res.json(await dbFor(req, async (db) => (await db.query(
    `SELECT id, tenant_id IS NULL AS is_global, kind, title, url, body, country, created_at FROM resources WHERE is_published ORDER BY kind, tenant_id NULLS FIRST, title`)).rows));
}));
pedagogyRouter.post('/resources', admin, ah(async (req, res) => {
  const b = parse(z.object({ title: z.string().trim().min(2).max(200), url: z.string().url().nullable().optional(), body: z.string().max(8000) }), req.body);
  // Les ressources d'établissement sont toujours des recommandations pédagogiques, jamais « officielles »
  const r = await dbFor(req, async (db) => (await db.query(
    `INSERT INTO resources (tenant_id, kind, title, url, body) VALUES ($1,'pedagogical',$2,$3,$4) RETURNING id`, [req.auth!.tenantId, b.title, b.url ?? null, b.body])).rows[0]);
  res.status(201).json(r);
}));
pedagogyRouter.delete('/resources/:id', admin, ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await dbFor(req, async (db) => { if (!(await db.query('DELETE FROM resources WHERE id=$1 AND tenant_id=$2', [id, req.auth!.tenantId])).rowCount) throw notFound(); });
  res.json({ ok: true });
}));
