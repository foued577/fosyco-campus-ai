import { Router, type Response } from 'express';
import { z } from 'zod';
import { ah, parse } from '../lib/http.js';
import { requireRole, requireAuth, dbFor, ctxOf } from '../auth/middleware.js';
import { assertFeature, assertSimulationQuota, recordUsage } from '../lib/quotas.js';
import { runTurn, closeSimulation, enqueueEvaluation } from '../ai/engine.js';
import { INTERVIEWERS } from '../ai/prompts.js';
import { HttpError, badRequest, conflict, forbidden, notFound, unavailable } from '../lib/errors.js';
import { config } from '../config.js';
import { oralCoaching } from '../lib/coaching.js';
import { logger } from '../lib/logger.js';

export const simulationsRouter = Router();
const uuid = z.string().uuid();
const FEATURE_FOR_MODE = { text: 'text_mode', voice: 'voice_mode', avatar: 'avatar_mode' } as const;

simulationsRouter.get('/interviewers', requireAuth, (_req, res) => { res.json(INTERVIEWERS); });

/** Démarre une simulation */
simulationsRouter.post('/', requireRole('student'), ah(async (req, res) => {
  const b = parse(z.object({
    scenario_id: uuid, level: z.enum(['beginner', 'intermediate', 'advanced', 'expert']),
    mode: z.enum(['text', 'voice', 'avatar']), interviewer_id: z.enum(INTERVIEWERS.map((i) => i.id) as [string, ...string[]]).optional(),
    assignment_id: uuid.optional(),
  }), req.body);
  // IA non hébergée : on refuse avant de créer la simulation (pas de quota consommé pour rien)
  if (config.AI_PROVIDER === 'none') throw unavailable('ai_unavailable');
  const sim = await dbFor(req, async (db) => {
    const profile = (await db.query('SELECT completed FROM student_profiles WHERE user_id=$1', [req.auth!.userId])).rows[0];
    if (!profile?.completed) throw badRequest('profile_required');
    const sc = (await db.query('SELECT id FROM scenarios WHERE id=$1 AND is_active', [b.scenario_id])).rows[0];
    if (!sc) throw notFound('scenario_not_found');
    await assertFeature(db, req.auth!.tenantId!, FEATURE_FOR_MODE[b.mode]);
    const allowed = (await db.query(`SELECT settings->'allowed_modes' AS m FROM tenants WHERE id=$1`, [req.auth!.tenantId])).rows[0]?.m;
    if (Array.isArray(allowed) && !allowed.includes(b.mode)) throw forbidden('mode_disabled_by_institution');
    await assertSimulationQuota(db, req.auth!.tenantId!);
    if (b.assignment_id) {
      const a = (await db.query(`SELECT 1 FROM assignments WHERE id=$1 AND student_user_id=$2 AND status='open'`, [b.assignment_id, req.auth!.userId])).rowCount;
      if (!a) throw notFound('assignment_not_found');
    }
    // Une seule simulation en cours à la fois : la précédente est abandonnée
    await db.query(`UPDATE simulations SET status='abandoned', ended_at=now() WHERE student_user_id=$1 AND tenant_id=$2 AND status='in_progress'`, [req.auth!.userId, req.auth!.tenantId]);
    const interviewer = INTERVIEWERS.find((i) => i.id === b.interviewer_id) ?? INTERVIEWERS[Math.floor(Math.random() * INTERVIEWERS.length)];
    const row = (await db.query(
      `INSERT INTO simulations (tenant_id, student_user_id, scenario_id, assignment_id, level, mode, interviewer)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, interviewer`,
      [req.auth!.tenantId, req.auth!.userId, b.scenario_id, b.assignment_id ?? null, b.level, b.mode, { id: interviewer.id, name: interviewer.name, gender: interviewer.gender }])).rows[0];
    await recordUsage(db, req.auth!.tenantId!, req.auth!.userId, 'simulation_started', 1);
    return row;
  });
  res.status(201).json(sim);
}));

/** Historique de l'étudiant */
simulationsRouter.get('/', requireRole('student'), ah(async (req, res) => {
  const rows = await dbFor(req, async (db) => (await db.query(
    `SELECT s.id, s.status, s.mode, s.level, s.started_at, s.ended_at, s.question_count, s.interviewer, sc.title, sc.code,
            e.overall_score, e.status AS evaluation_status
       FROM simulations s JOIN scenarios sc ON sc.id=s.scenario_id LEFT JOIN evaluations e ON e.simulation_id=s.id
      WHERE s.student_user_id=$1 AND s.tenant_id=$2 ORDER BY s.started_at DESC LIMIT 200`, [req.auth!.userId, req.auth!.tenantId])).rows);
  res.json(rows);
}));

/** Détail (étudiant concerné ou personnel autorisé, filtré par la RLS) */
simulationsRouter.get('/:id', requireRole('student', 'admin', 'collaborator'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const data = await dbFor(req, async (db) => {
    const sim = (await db.query(
      `SELECT s.*, sc.title, sc.code, sc.max_questions, u.display_name AS student_name FROM simulations s
         JOIN scenarios sc ON sc.id=s.scenario_id JOIN users u ON u.id=s.student_user_id WHERE s.id=$1`, [id])).rows[0];
    if (!sim) throw notFound();
    const messages = (await db.query('SELECT id, role, content, input_mode, metrics, created_at FROM messages WHERE simulation_id=$1 ORDER BY id', [id])).rows;
    const evaluation = (await db.query('SELECT status, overall_score, criteria, report, created_at, model FROM evaluations WHERE simulation_id=$1', [id])).rows[0] ?? null;
    return { simulation: sim, messages, evaluation, coaching: sim.status === 'in_progress' ? null : oralCoaching(messages) };
  });
  res.json(data);
}));

function sse(res: Response) {
  res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  return (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * Tour de parole : envoie la réponse de l'étudiant (facultative au premier tour ou pour reprendre)
 * et reçoit la réplique de l'interlocuteur en flux SSE : token… puis done | error.
 */
simulationsRouter.post('/:id/turn', requireRole('student'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const b = parse(z.object({
    content: z.string().trim().min(1).max(4000).optional(), input_mode: z.enum(['text', 'voice']).default('text'), end: z.boolean().default(false),
    metrics: z.object({ think_ms: z.number().int().min(0).max(600_000).optional(), speak_ms: z.number().int().min(0).max(900_000).optional() }).strict().optional(),
  }), req.body);
  const ctrl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
  // Les erreurs survenant avant le premier jeton sont renvoyées en JSON classique
  let send: ReturnType<typeof sse> | null = null;
  try {
    const r = await runTurn(ctxOf(req), id, b.content ?? null, {
      inputMode: b.input_mode, endRequested: b.end, signal: ctrl.signal, metrics: b.content ? b.metrics : undefined,
      onToken: (t) => { send ??= sse(res); send('token', { t }); },
    });
    send ??= sse(res);
    send('done', r);
    res.end();
  } catch (err) {
    if (!send) throw err;
    const code = err instanceof HttpError ? err.code : 'internal_error';
    if (!(err instanceof HttpError)) logger.error({ err }, 'turn failed');
    (send as ReturnType<typeof sse>)('error', { error: code });
    res.end();
  }
}));

/** Arrêt immédiat sans réplique de l'IA (ex. IA indisponible) */
simulationsRouter.post('/:id/finish', requireRole('student'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const status = await dbFor(req, async (db) => {
    const s = (await db.query('SELECT status, student_user_id FROM simulations WHERE id=$1', [id])).rows[0];
    if (!s || s.student_user_id !== req.auth!.userId) throw notFound();
    if (s.status !== 'in_progress') throw conflict('simulation_closed');
    const answers = (await db.query(`SELECT count(*)::int AS n FROM messages WHERE simulation_id=$1 AND role='student'`, [id])).rows[0].n;
    return closeSimulation(db, id, answers);
  });
  if (status === 'completed') enqueueEvaluation(ctxOf(req), id);
  res.json({ status });
}));

/** Relance une évaluation échouée (ex. IA momentanément indisponible) */
simulationsRouter.post('/:id/evaluation/retry', requireRole('student'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await dbFor(req, async (db) => {
    const r = await db.query(`UPDATE evaluations SET status='pending', error=NULL WHERE simulation_id=$1 AND student_user_id=$2 AND status='failed'`, [id, req.auth!.userId]);
    if (!r.rowCount) throw conflict('not_retryable');
  });
  enqueueEvaluation(ctxOf(req), id);
  res.json({ ok: true });
}));

simulationsRouter.delete('/:id', requireRole('student'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  await dbFor(req, async (db) => { if (!(await db.query('DELETE FROM simulations WHERE id=$1 AND student_user_id=$2', [id, req.auth!.userId])).rowCount) throw notFound(); });
  res.json({ ok: true });
}));
