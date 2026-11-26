import type { Db } from '../db/pool.js';

/** Scénario conseillé pour travailler chaque critère faible */
const CRITERION_TO_SCENARIO: Record<string, string> = {
  presentation: 'classic', background_coherence: 'atypical', study_project: 'study_project', motivation: 'classic',
  professional_project: 'professional', oral_expression: 'pressure', argumentation: 'hard_questions', clarity: 'hard_questions',
  responsiveness: 'pressure',
};

/**
 * Recommandations calculées uniquement à partir des évaluations réelles de l'étudiant :
 * moyenne des 3 dernières évaluations par critère → critères les plus faibles → scénarios ciblés.
 */
export async function recommendationsFor(db: Db, tenantId: string, studentId: string) {
  const rows = (await db.query(
    `WITH last AS (SELECT criteria FROM evaluations WHERE tenant_id=$1 AND student_user_id=$2 AND status='ready' ORDER BY created_at DESC LIMIT 3)
     SELECT c->>'key' AS key, c->>'label' AS label, round(avg((c->>'score')::numeric))::int AS avg
       FROM last, jsonb_array_elements(last.criteria) c WHERE (c->>'assessed')::boolean GROUP BY 1,2 ORDER BY avg ASC`, [tenantId, studentId])).rows;
  if (!rows.length) return { basedOn: 0, items: [{ kind: 'start', scenario_code: 'classic', reason: 'first_simulation' }] };
  const weakest = rows.filter((r) => r.avg < 75).slice(0, 3);
  const items = weakest.map((r) => ({ kind: 'criterion', criterion: r.key, label: r.label, avg: r.avg, scenario_code: CRITERION_TO_SCENARIO[r.key] ?? 'full' }));
  if (!items.length) items.push({ kind: 'criterion', criterion: 'all', label: 'Entretien complet', avg: rows[0].avg, scenario_code: 'full' } as never);
  const basedOn = Number((await db.query(`SELECT count(*) FROM evaluations WHERE tenant_id=$1 AND student_user_id=$2 AND status='ready'`, [tenantId, studentId])).rows[0].count);
  return { basedOn, items };
}
