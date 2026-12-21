import { withDb, type Db, type DbContext } from '../db/pool.js';
import { notFound, conflict } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { recordUsage } from '../lib/quotas.js';
import { chatJson, chatStream, type ChatMessage } from './provider.js';
import {
  CLOSING_INSTRUCTION, CRITERIA, END_MARKER, EVALUATION_JSON_SCHEMA, INTERVIEWERS, STUDENT_ENDED_INSTRUCTION, TIME_BUDGET_MIN, timeCheckInstruction,
  evaluationOutput, evaluationPrompt, interviewerSystemPrompt, normalize, openingInstruction, profileSchema,
  profileToText, verifyQuote, type StudentProfile,
} from './prompts.js';

export interface SimContext {
  sim: { id: string; tenant_id: string; student_user_id: string; level: string; mode: 'text' | 'voice' | 'avatar'; status: string; interviewer: { id: string }; question_count: number; started_at: string | Date };
  scenario: { title: Record<string, string>; interviewer_guidance: string; focus_topics: string[]; objectives: string[]; max_questions: number };
  profile: StudentProfile;
  messages: { id: number; role: 'interviewer' | 'student'; content: string; created_at: string }[];
  tenantNotes: string;
  /** Faiblesses observées lors des séances précédentes (relances ciblées) */
  focusPoints: string[];
}

/**
 * Points à vérifier : faiblesses des deux derniers rapports et éléments « à clarifier » de la dernière
 * analyse du projet. Textes courts, dédoublonnés, au plus 5.
 */
export async function previousFocus(db: Db, studentId: string, tenantId: string, excludeSimId: string): Promise<string[]> {
  const evs = (await db.query(
    `SELECT report->'weaknesses' AS w FROM evaluations WHERE student_user_id=$1 AND tenant_id=$2 AND status='ready' AND simulation_id<>$3
      ORDER BY created_at DESC LIMIT 2`, [studentId, tenantId, excludeSimId])).rows;
  const an = (await db.query(
    `SELECT result->'to_clarify' AS c FROM project_analyses WHERE student_user_id=$1 AND tenant_id=$2 ORDER BY created_at DESC LIMIT 1`,
    [studentId, tenantId])).rows[0];
  const items: string[] = [];
  for (const e of evs) for (const w of Array.isArray(e.w) ? e.w : []) if (typeof w?.point === 'string') items.push(w.point);
  for (const c of Array.isArray(an?.c) ? an.c : []) if (typeof c === 'string') items.push(c);
  const seen = new Set<string>();
  return items.map((x) => x.replace(/\s+/g, ' ').trim().slice(0, 220))
    .filter((x) => x.length > 5 && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
    .slice(0, 5);
}

export async function loadSimContext(db: Db, simId: string): Promise<SimContext> {
  const sim = (await db.query('SELECT * FROM simulations WHERE id = $1', [simId])).rows[0];
  if (!sim) throw notFound();
  const scenario = (await db.query('SELECT title, interviewer_guidance, focus_topics, objectives, max_questions FROM scenarios WHERE id = $1', [sim.scenario_id])).rows[0];
  const pRow = (await db.query('SELECT data FROM student_profiles WHERE user_id = $1', [sim.student_user_id])).rows[0];
  const parsed = profileSchema.safeParse(pRow?.data ?? {});
  const profile = parsed.success ? parsed.data : profileSchema.parse({ general: { first_name: 'Étudiant' } });
  const messages = (await db.query('SELECT id, role, content, created_at FROM messages WHERE simulation_id = $1 ORDER BY id', [simId])).rows;
  const t = (await db.query(`SELECT settings->>'pedagogical_notes' AS notes FROM tenants WHERE id = $1`, [sim.tenant_id])).rows[0];
  const focusPoints = await previousFocus(db, sim.student_user_id, sim.tenant_id, simId).catch(() => []);
  return { sim, scenario, profile, messages, tenantNotes: t?.notes ?? '', focusPoints };
}

export function buildChat(ctx: SimContext, extraInstruction?: string): ChatMessage[] {
  const interviewer = INTERVIEWERS.find((i) => i.id === ctx.sim.interviewer?.id) ?? INTERVIEWERS[0];
  const system = interviewerSystemPrompt({
    profile: ctx.profile, level: ctx.sim.level, interviewer, tenantNotes: ctx.tenantNotes, mode: ctx.sim.mode, focusPoints: ctx.focusPoints,
    scenario: { ...ctx.scenario, title: ctx.scenario.title.fr ?? Object.values(ctx.scenario.title)[0] },
  });
  const chat: ChatMessage[] = [{ role: 'system', content: system }, { role: 'user', content: openingInstruction(ctx.profile.general.first_name) }];
  for (const m of ctx.messages) chat.push({ role: m.role === 'interviewer' ? 'assistant' : 'user', content: m.content });
  if (extraInstruction) {
    const last = chat[chat.length - 1];
    if (last.role === 'user') last.content += `\n\n${extraInstruction}`;
    else chat.push({ role: 'user', content: extraInstruction });
  }
  return chat;
}

/** Filtre de flux : retient la fin du texte tant qu'elle pourrait être le début du marqueur de fin. */
export function markerFilter(emit: (s: string) => void) {
  let held = '';
  return {
    push(piece: string) {
      held += piece;
      const idx = held.indexOf(END_MARKER);
      if (idx >= 0) { emit(held.slice(0, idx)); held = ''; return; }
      let keep = 0;
      for (let k = Math.min(END_MARKER.length - 1, held.length); k > 0; k--) {
        if (END_MARKER.startsWith(held.slice(-k))) { keep = k; break; }
      }
      emit(held.slice(0, held.length - keep));
      held = held.slice(held.length - keep);
    },
    flush() { if (held && !END_MARKER.startsWith(held)) emit(held); held = ''; },
  };
}

export const cleanReply = (t: string) => t.replace(END_MARKER, '').replace(/<<\s*FIN\s*>>/gi, '').trim();

/**
 * Tour d'entretien : enregistre la réponse de l'étudiant (si fournie), génère la
 * réplique de l'interlocuteur en streaming, l'enregistre, et clôt si nécessaire.
 */
export async function runTurn(dbCtx: DbContext, simId: string, studentText: string | null, opts: {
  inputMode: 'text' | 'voice'; endRequested?: boolean; signal: AbortSignal; onToken: (t: string) => void;
  /** Mesures de la réponse orale (temps de réflexion, durée de parole), relevées par le navigateur */
  metrics?: { think_ms?: number; speak_ms?: number };
}) {
  const ctx = await withDb(dbCtx, async (db) => {
    const c = await loadSimContext(db, simId);
    if (c.sim.student_user_id !== dbCtx.userId) throw notFound();
    if (c.sim.status !== 'in_progress') throw conflict('simulation_closed');
    const last = c.messages[c.messages.length - 1];
    if (studentText) {
      if (!last || last.role !== 'interviewer') throw conflict('not_your_turn');
      const m = (await db.query(
        `INSERT INTO messages (simulation_id, tenant_id, student_user_id, role, content, input_mode, metrics) VALUES ($1,$2,$3,'student',$4,$5,$6) RETURNING id, role, content, created_at`,
        [simId, c.sim.tenant_id, c.sim.student_user_id, studentText, opts.inputMode, opts.metrics ? JSON.stringify(opts.metrics) : null])).rows[0];
      c.messages.push(m);
    } else if (last && last.role === 'interviewer' && !opts.endRequested) {
      throw conflict('awaiting_student_answer');
    }
    return c;
  });

  const answers = ctx.messages.filter((m) => m.role === 'student').length;
  const hardLimit = ctx.scenario.max_questions + 3;
  let instruction: string | undefined;
  const { budget, elapsed } = timing(ctx);
  if (opts.endRequested) instruction = STUDENT_ENDED_INSTRUCTION;
  else if (answers >= ctx.scenario.max_questions || (answers >= 2 && elapsed >= budget)) instruction = CLOSING_INSTRUCTION;
  else if (answers >= 2 && elapsed >= budget * 0.75 && elapsed < budget * 0.75 + 3) instruction = timeCheckInstruction(budget - elapsed);

  const filter = markerFilter(opts.onToken);
  const result = await chatStream(buildChat(ctx, instruction), (t) => filter.push(t), { signal: opts.signal });
  filter.flush();

  const reply = cleanReply(result.text);
  const ended = result.text.includes(END_MARKER) || Boolean(instruction) || answers >= hardLimit;

  // Réponse interrompue (l'étudiant a coupé la parole ou s'est déconnecté) : on garde ce qui a été dit.
  if (!reply) return { reply: '', ended: false, aborted: result.aborted, simulationId: simId };

  await withDb(dbCtx, async (db) => {
    await db.query(`INSERT INTO messages (simulation_id, tenant_id, student_user_id, role, content) VALUES ($1,$2,$3,'interviewer',$4)`,
      [simId, ctx.sim.tenant_id, ctx.sim.student_user_id, reply]);
    await db.query('UPDATE simulations SET question_count = question_count + 1 WHERE id = $1', [simId]);
    await recordUsage(db, ctx.sim.tenant_id, ctx.sim.student_user_id, 'ai_tokens', result.evalCount + result.promptCount);
    if (ended && !result.aborted) await closeSimulation(db, simId, answers);
  });
  if (ended && !result.aborted) enqueueEvaluation(dbCtx, simId);
  return { reply, ended: ended && !result.aborted, aborted: result.aborted, simulationId: simId };
}

/** Durée visée et temps écoulé (minutes) depuis le début de la simulation */
export function timing(ctx: Pick<SimContext, 'sim'>, now = Date.now()) {
  const budget = TIME_BUDGET_MIN[ctx.sim.level] ?? 18;
  const started = new Date(ctx.sim.started_at).getTime();
  const elapsed = Number.isFinite(started) ? (now - started) / 60_000 : 0;
  return { budget, elapsed };
}

export async function closeSimulation(db: Db, simId: string, answers: number) {
  const status = answers >= 2 ? 'completed' : 'abandoned';
  await db.query(`UPDATE simulations SET status = $2, ended_at = now() WHERE id = $1 AND status = 'in_progress'`, [simId, status]);
  await db.query(`UPDATE assignments SET status = 'done' WHERE id = (SELECT assignment_id FROM simulations WHERE id = $1) AND $2 = 'completed'`, [simId, status]);
  if (status === 'completed') {
    const s = (await db.query('SELECT tenant_id, student_user_id FROM simulations WHERE id = $1', [simId])).rows[0];
    await db.query(`INSERT INTO evaluations (simulation_id, tenant_id, student_user_id, status) VALUES ($1,$2,$3,'pending') ON CONFLICT (simulation_id) DO NOTHING`,
      [simId, s.tenant_id, s.student_user_id]);
  }
  return status;
}

// ---------------------------------------------------------------------------
// Évaluation (tâche de fond, reprise au redémarrage si interrompue)
// ---------------------------------------------------------------------------
const running = new Set<string>();

export function enqueueEvaluation(dbCtx: DbContext, simId: string) {
  if (running.has(simId)) return;
  running.add(simId);
  evaluate(dbCtx, simId)
    .catch((err) => logger.error({ err, simId }, 'evaluation failed'))
    .finally(() => running.delete(simId));
}

export async function evaluate(dbCtx: DbContext, simId: string) {
  const ctx = await withDb(dbCtx, (db) => loadSimContext(db, simId));
  const ev = await withDb(dbCtx, async (db) => (await db.query('SELECT status FROM evaluations WHERE simulation_id = $1', [simId])).rows[0]);
  if (!ev || ev.status === 'ready') return;

  const transcript = ctx.messages.map((m) => `${m.role === 'interviewer' ? 'INTERLOCUTEUR' : 'ÉTUDIANT'} : ${m.content}`).join('\n');
  const studentCorpus = normalize(ctx.messages.filter((m) => m.role === 'student').map((m) => m.content).join(' \n '));
  const scenarioTitle = ctx.scenario.title.fr ?? '';
  try {
    const { data, model, tokens } = await chatJson<unknown>(
      [{ role: 'user', content: evaluationPrompt(transcript, profileToText(ctx.profile), scenarioTitle, ctx.sim.level, ctx.sim.mode) }],
      EVALUATION_JSON_SCHEMA,
    );
    const out = evaluationOutput.parse(data);
    const report = buildReport(out, studentCorpus);
    await withDb(dbCtx, async (db) => {
      await db.query(
        `UPDATE evaluations SET status='ready', overall_score=$2, criteria=$3, report=$4, model=$5, error=NULL WHERE simulation_id=$1`,
        [simId, report.overall_score, JSON.stringify(report.criteria), JSON.stringify(report.report), model]);
      await recordUsage(db, ctx.sim.tenant_id, ctx.sim.student_user_id, 'ai_tokens', tokens);
      await recordUsage(db, ctx.sim.tenant_id, ctx.sim.student_user_id, 'evaluation', 1);
    });
  } catch (err) {
    await withDb(dbCtx, (db) => db.query(`UPDATE evaluations SET status='failed', error=$2 WHERE simulation_id=$1`, [simId, (err as Error).message.slice(0, 300)]));
    throw err;
  }
}

/**
 * Construit le rapport final à partir de la sortie du modèle :
 * - chaque citation est vérifiée contre les réponses réelles de l'étudiant (les autres sont écartées)
 * - le score global est recalculé côté serveur (moyenne des critères observés), jamais pris tel quel du modèle
 */
export function buildReport(out: ReturnType<typeof evaluationOutput.parse>, studentCorpus: string) {
  const criteria = CRITERIA.map((c) => {
    const m = out.criteria.find((x) => x.key === c.key);
    if (!m) return { key: c.key, label: c.fr, score: null as number | null, assessed: false, justification: 'Critère non évalué.', evidence: [] as string[], evidence_verified: false };
    const evidence = m.evidence.filter((q) => verifyQuote(q, studentCorpus)).slice(0, 3);
    const assessed = m.assessed !== false;
    return {
      key: c.key, label: c.fr, score: assessed ? Math.max(0, Math.min(100, m.score)) : null, assessed,
      justification: m.justification, evidence, evidence_verified: evidence.length > 0,
    };
  });
  const observed = criteria.filter((c) => c.assessed && c.score !== null);
  const overall = observed.length ? Math.round(observed.reduce((a, c) => a + (c.score as number), 0) / observed.length) : 0;
  const keepIfVerified = <T extends { evidence: string }>(arr: T[]) =>
    arr.map((x) => ({ ...x, evidence_verified: verifyQuote(x.evidence, studentCorpus) }))
      .map((x) => (x.evidence_verified ? x : { ...x, evidence: '' }));
  const report = {
    summary: out.summary,
    coverage: { observed: observed.length, total: CRITERIA.length },
    strengths: keepIfVerified(out.strengths).slice(0, 6),
    weaknesses: keepIfVerified(out.weaknesses).slice(0, 6),
    answers_to_improve: out.answers_to_improve
      .filter((a) => verifyQuote(a.answer_excerpt, studentCorpus)).slice(0, 4),
    personalized_advice: out.personalized_advice.slice(0, 8),
    progression_plan: out.progression_plan.slice(0, 6),
    disclaimer: 'Score pédagogique FoSyCo : il ne représente ni une note officielle de Campus France ni une prédiction d\'admission ou de visa.',
  };
  return { overall_score: overall, criteria, report };
}

/** Au démarrage : relance les évaluations restées en attente (redémarrage, panne IA). */
export async function resumePendingEvaluations() {
  const rows = await withDb({ isSuper: true }, async (db) =>
    (await db.query(`SELECT simulation_id, tenant_id, student_user_id FROM evaluations WHERE status IN ('pending') AND created_at > now() - interval '7 days'`)).rows);
  for (const r of rows) enqueueEvaluation({ userId: r.student_user_id, tenantId: r.tenant_id, role: 'student' }, r.simulation_id);
  return rows.length;
}
