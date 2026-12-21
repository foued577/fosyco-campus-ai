import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTenant, agent } from './helpers.js';
import { startFakeOllama, type FakeOllama } from './fake-ollama.js';
import { markerFilter } from '../src/ai/engine.js';

let T: Awaited<ReturnType<typeof createTenant>>;
let O: Awaited<ReturnType<typeof createTenant>>;
let fake: FakeOllama;

const profile = {
  general: { first_name: 'Awa', country: 'Sénégal', preferred_language: 'fr', french_level: 'C1' },
  academic: { last_degree: 'Licence en gestion', institution: 'Université X', specialty: 'Gestion' },
  study_project: { target_program: 'Master informatique', motivations: 'Le numérique me passionne' },
  career: { target_job: 'Data analyst' }, practical: {},
};

function parseSse(text: string) {
  return text.split('\n\n').filter(Boolean).map((b) => {
    const ev = /event: (.+)/.exec(b)?.[1]; const data = /data: (.+)/.exec(b)?.[1];
    return { ev, data: data ? JSON.parse(data) : null };
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitEval(a: ReturnType<typeof agent>, id: string) {
  for (let i = 0; i < 50; i++) { const r = await a.get(`/api/simulations/${id}`); if (r.body.evaluation?.status !== 'pending') return r.body.evaluation; await sleep(100); }
  throw new Error('evaluation timeout');
}

beforeAll(async () => {
  fake = await startFakeOllama(59999);
  T = await createTenant('ecole-sim', 'professional');
  O = await createTenant('ecole-autre', 'starter');
});
afterAll(async () => { await fake.close(); });

describe('filtre du marqueur de fin', () => {
  it('ne laisse jamais passer <<FIN>> même découpé', () => {
    let out = ''; const f = markerFilter((s) => (out += s));
    for (const p of ['Merci. <', '<F', 'IN', '>>']) f.push(p); f.flush();
    expect(out).toBe('Merci. ');
  });
  it('restitue un "<" légitime', () => {
    let out = ''; const f = markerFilter((s) => (out += s));
    f.push('a < b'); f.flush(); expect(out).toBe('a < b');
  });
});

describe('profil et analyse', () => {
  it('refuse de démarrer sans profil', async () => {
    const sc = (await T.s1.get('/api/pedagogy/scenarios')).body[0];
    const r = await T.s1.post('/api/simulations', { scenario_id: sc.id, level: 'beginner', mode: 'text' });
    expect(r.status).toBe(400); expect(r.body.error).toBe('profile_required');
  });
  it('enregistre le profil', async () => {
    const r = await T.s1.put('/api/student/profile', profile);
    expect(r.body.completed).toBe(true);
    expect((await T.s1.get('/api/student/profile')).body.data.general.first_name).toBe('Awa');
  });
  it('AI Study Project Analyzer : produit une analyse et l\'enregistre', async () => {
    const r = await T.s1.post('/api/student/analyzer', {});
    expect(r.status).toBe(201);
    expect(r.body.result.transitions[0].to).toBe('Informatique');
    const prompt = fake.requests.at(-1).messages[0].content;
    expect(prompt).toContain('Licence en gestion'); expect(prompt).toContain('Master informatique');
    expect((await T.s1.get('/api/student/analyzer')).body.length).toBe(1);
  });
});

describe('entretien complet', () => {
  let simId = '';
  it('démarre et l\'IA ouvre l\'entretien en streaming', async () => {
    const sc = (await T.s1.get('/api/pedagogy/scenarios')).body.find((s: any) => s.code === 'classic');
    const r = await T.s1.post('/api/simulations', { scenario_id: sc.id, level: 'intermediate', mode: 'text' });
    expect(r.status).toBe(201); simId = r.body.id;
    const t = await T.s1.post(`/api/simulations/${simId}/turn`, {});
    const events = parseSse(t.text);
    expect(events.filter((e) => e.ev === 'token').length).toBeGreaterThan(3);
    expect(events.at(-1)!.data.reply).toContain('présenter');
    // Le prompt système est personnalisé avec le profil
    const sys = fake.requests.at(-1).messages[0].content;
    expect(sys).toContain('Awa'); expect(sys).toContain('Licence en gestion'); expect(sys).toContain('Niveau INTERMÉDIAIRE');
  });
  it('refuse deux répliques IA consécutives sans réponse', async () => {
    expect((await T.s1.post(`/api/simulations/${simId}/turn`, {})).status).toBe(409);
  });
  it('l\'historique de conversation est transmis au modèle (contexte conservé)', async () => {
    await T.s1.post(`/api/simulations/${simId}/turn`, { content: 'Je m\'appelle Awa, j\'ai une licence en gestion obtenue à Dakar en 2024.' });
    await T.s1.post(`/api/simulations/${simId}/turn`, { content: 'Euh je souhaite faire un master en informatique car le numérique me passionne.', input_mode: 'voice', metrics: { think_ms: 2400, speak_ms: 6000 } });
    const msgs = fake.requests.at(-1).messages;
    expect(msgs.some((m: any) => m.role === 'user' && m.content.includes('licence en gestion obtenue'))).toBe(true);
    expect(msgs.filter((m: any) => m.role === 'assistant').length).toBe(2);
  });
  it('un autre étudiant ne peut ni lire ni jouer cette simulation', async () => {
    expect((await T.s2.get(`/api/simulations/${simId}`)).status).toBe(404);
    expect((await T.s2.post(`/api/simulations/${simId}/turn`, { content: 'x' })).status).toBe(404);
    expect((await O.admin.get(`/api/simulations/${simId}`)).status).toBe(404);
  });
  it('l\'étudiant termine : clôture, marqueur masqué, évaluation générée', async () => {
    const t = await T.s1.post(`/api/simulations/${simId}/turn`, { content: 'Je pense avoir tout dit.', end: true });
    const done = parseSse(t.text).at(-1)!.data;
    expect(done.ended).toBe(true);
    expect(done.reply).not.toContain('<<');
    expect(t.text).not.toContain('FIN>>');
    const ev = await waitEval(T.s1, simId);
    expect(ev.status).toBe('ready');
  });
  it('rapport : citations inventées écartées, score recalculé côté serveur', async () => {
    const ev = (await T.s1.get(`/api/simulations/${simId}`)).body.evaluation;
    const pres = ev.criteria.find((c: any) => c.key === 'presentation');
    expect(pres.evidence).toHaveLength(1);
    expect(pres.evidence[0]).not.toContain('inventée');
    expect(pres.evidence_verified).toBe(true);
    const pro = ev.criteria.find((c: any) => c.key === 'professional_project');
    expect(pro.assessed).toBe(false);
    const observed = ev.criteria.filter((c: any) => c.assessed).map((c: any) => c.score);
    expect(ev.overall_score).toBe(Math.round(observed.reduce((a: number, b: number) => a + b, 0) / observed.length));
    expect(ev.overall_score).not.toBe(100);
    expect(ev.report.weaknesses[0].evidence).toBe('');
    expect(ev.report.answers_to_improve).toHaveLength(1);
    expect(ev.report.disclaimer).toMatch(/ni une note officielle/);
  });
  it('coaching oral : mesures enregistrées et indicateurs calculés', async () => {
    const d = (await T.s1.get(`/api/simulations/${simId}`)).body;
    const voice = d.messages.find((m: any) => m.input_mode === 'voice');
    expect(voice.metrics).toEqual({ think_ms: 2400, speak_ms: 6000 });
    expect(d.coaching.summary.answers).toBe(3);
    expect(d.coaching.summary.voice_answers).toBe(1);
    expect(d.coaching.summary.avg_wpm).toBe(130); // 13 mots en 6 s
    expect(d.coaching.summary.avg_think_s).toBe(2.4);
    expect(d.coaching.summary.top_fillers[0]).toEqual({ word: 'euh', count: 1 });
    const p = (await T.s1.get('/api/student/progress')).body;
    expect(p.oral).toHaveLength(1);
  });
  it('mesures invalides refusées', async () => {
    const r = await T.s1.post(`/api/simulations/${simId}/turn`, { content: 'x', metrics: { think_ms: -1 } });
    expect(r.status).toBe(400);
  });
  it('simulation close : plus aucun tour possible', async () => {
    expect((await T.s1.post(`/api/simulations/${simId}/turn`, { content: 'encore' })).status).toBe(409);
  });
  it('le coach qui suit l\'étudiant voit le rapport ; l\'admin aussi', async () => {
    expect((await T.coach.get(`/api/simulations/${simId}`)).status).toBe(200);
    expect((await T.admin.get(`/api/simulations/${simId}`)).body.evaluation.status).toBe('ready');
  });
  it('tableaux de bord alimentés par les données réelles', async () => {
    const d = (await T.s1.get('/api/student/dashboard')).body;
    expect(d.stats.completed).toBe(1);
    expect(d.recommendations.basedOn).toBe(1);
    const p = (await T.s1.get('/api/student/progress')).body;
    expect(p.timeline).toHaveLength(1);
    const s = (await T.admin.get('/api/pedagogy/stats')).body;
    expect(s.totals.simulations).toBe(1); expect(s.totals.completed).toBe(1);
    expect(s.difficulties.length).toBeGreaterThan(0);
    // L'autre établissement ne voit rien
    expect((await O.admin.get('/api/pedagogy/stats')).body.totals.simulations).toBe(0);
  });
  it('séance suivante : l\'interlocuteur vérifie les points faibles relevés', async () => {
    const sc = (await T.s1.get('/api/pedagogy/scenarios')).body.find((s: any) => s.code === 'classic');
    const r = await T.s1.post('/api/simulations', { scenario_id: sc.id, level: 'expert', mode: 'text' });
    await T.s1.post(`/api/simulations/${r.body.id}/turn`, {});
    const sys = fake.requests.at(-1).messages[0].content;
    expect(sys).toContain('POINTS À VÉRIFIER');
    expect(sys).toContain('DÉROULÉ CONSEILLÉ');
    expect(sys).toContain('Niveau EXPERT');
    expect(sys).toContain('environ 20 minutes');
    await T.s1.post(`/api/simulations/${r.body.id}/finish`);
  });
});

describe('résilience IA', () => {
  it('IA indisponible : erreur explicite, aucune réplique inventée', async () => {
    await T.s2.put('/api/student/profile', profile);
    const sc = (await T.s2.get('/api/pedagogy/scenarios')).body[0];
    const sim = (await T.s2.post('/api/simulations', { scenario_id: sc.id, level: 'beginner', mode: 'text' })).body;
    fake.mode = 'down';
    const r = await T.s2.post(`/api/simulations/${sim.id}/turn`, {});
    expect(r.status).toBe(503); expect(r.body.error).toBe('ai_error');
    expect((await T.s2.get(`/api/simulations/${sim.id}`)).body.messages).toHaveLength(0);
    // Reprise quand l'IA revient
    fake.mode = 'ok';
    const ok = await T.s2.post(`/api/simulations/${sim.id}/turn`, {});
    expect(ok.status).toBe(200);
  });
  it('sortie JSON invalide : évaluation marquée en échec puis relançable', async () => {
    const sims = (await T.s2.get('/api/simulations')).body;
    const id = sims[0].id;
    await T.s2.post(`/api/simulations/${id}/turn`, { content: 'Je m\'appelle Moussa et je viens du Mali pour étudier.' });
    await T.s2.post(`/api/simulations/${id}/turn`, { content: 'Je veux étudier la gestion de projet numérique à Lyon.' });
    fake.mode = 'bad_json';
    await T.s2.post(`/api/simulations/${id}/finish`);
    expect((await waitEval(T.s2, id)).status).toBe('failed');
    fake.mode = 'ok';
    expect((await T.s2.post(`/api/simulations/${id}/evaluation/retry`)).status).toBe(200);
    expect((await waitEval(T.s2, id)).status).toBe('ready');
  });
});

describe('scénarios et attributions', () => {
  it('Starter ne peut pas créer de scénario personnalisé ; Professional oui', async () => {
    const body = { title: { fr: 'Mon scénario' }, description: { fr: 'desc' }, focus_topics: ['motivation'], interviewer_guidance: 'Insiste sur la motivation.', default_level: 'advanced', max_questions: 6 };
    expect((await O.admin.post('/api/pedagogy/scenarios', body)).status).toBe(403);
    const r = await T.admin.post('/api/pedagogy/scenarios', body);
    expect(r.status).toBe(201);
    // visible dans T, invisible dans O
    expect((await T.s1.get('/api/pedagogy/scenarios')).body.some((s: any) => s.id === r.body.id)).toBe(true);
    expect((await O.s1.get('/api/pedagogy/scenarios')).body.some((s: any) => s.id === r.body.id)).toBe(false);
    // les étudiants ne voient pas les consignes internes
    expect((await T.s1.get('/api/pedagogy/scenarios')).body.find((s: any) => s.id === r.body.id).interviewer_guidance).toBe('');
  });
  it('un établissement ne peut pas modifier un scénario FoSyCo global', async () => {
    const g = (await T.admin.get('/api/pedagogy/scenarios')).body.find((s: any) => s.is_global);
    const r = await T.admin.put(`/api/pedagogy/scenarios/${g.id}`, { title: { fr: 'Hack' }, description: { fr: '' }, focus_topics: ['x'], interviewer_guidance: 'xxxxxxxxxxxx', default_level: 'beginner', max_questions: 5 });
    expect(r.status).toBe(404);
  });
  it('le coach peut attribuer à son étudiant mais pas à un étudiant non suivi', async () => {
    const sc = (await T.coach.get('/api/pedagogy/scenarios')).body[0];
    expect((await T.coach.post('/api/pedagogy/assignments', { scenario_id: sc.id, student_ids: [T.ids.s1], level: 'advanced' })).status).toBe(201);
    expect((await T.coach.post('/api/pedagogy/assignments', { scenario_id: sc.id, student_ids: [T.ids.s2], level: 'advanced' })).status).toBe(403);
    expect((await O.admin.post('/api/pedagogy/assignments', { scenario_id: sc.id, student_ids: [T.ids.s1], level: 'advanced' })).status).toBe(403);
    const d = (await T.s1.get('/api/student/dashboard')).body;
    expect(d.assignments).toHaveLength(1);
  });
  it('le coach ne peut pas consulter la fiche d\'un étudiant non suivi', async () => {
    expect((await T.coach.get(`/api/pedagogy/students/${T.ids.s1}`)).status).toBe(200);
    expect((await T.coach.get(`/api/pedagogy/students/${T.ids.s2}`)).status).toBe(403);
  });
});

describe('RGPD', () => {
  it('export puis suppression de l\'historique', async () => {
    const e = await T.s2.get('/api/auth/me/export');
    expect(e.body.simulations.length).toBeGreaterThan(0);
    expect(e.body.messages.length).toBeGreaterThan(0);
    await T.s2.delete('/api/auth/me/history');
    expect((await T.s2.get('/api/simulations')).body).toHaveLength(0);
  });
  it('documents : refusés sans consentement, supprimés au retrait du consentement', async () => {
    const up = () => T.s2.raw.post('/api/student/documents').set('x-fosyco-csrf', '1').attach('file', Buffer.from('Relevé de notes : gestion 14/20'), { filename: 'notes.txt', contentType: 'text/plain' });
    expect((await up()).status).toBe(403);
    await T.s2.post('/api/student/consents', { kind: 'documents', granted: true });
    expect((await up()).status).toBe(201);
    expect((await T.s2.get('/api/student/documents')).body).toHaveLength(1);
    // un admin ne peut pas lire les documents personnels
    await T.s2.post('/api/student/consents', { kind: 'documents', granted: false });
    expect((await T.s2.get('/api/student/documents')).body).toHaveLength(0);
  });
  it('microphone : transcription refusée sans consentement', async () => {
    const r = await T.s2.raw.post('/api/voice/stt').set('x-fosyco-csrf', '1').attach('audio', Buffer.from('xx'), { filename: 'a.webm', contentType: 'audio/webm' });
    expect(r.status).toBe(403); expect(r.body.error).toBe('microphone_consent_required');
  });
  it('suppression du compte', async () => {
    const a = await import('./helpers.js').then((h) => h.login('s2@ecole-autre.test', 'Password-123456'));
    expect((await a.delete('/api/auth/me', { password: 'mauvais' })).status).toBe(400);
    expect((await a.delete('/api/auth/me', { password: 'Password-123456' })).status).toBe(200);
    expect((await agent().post('/api/auth/login', { email: 's2@ecole-autre.test', password: 'Password-123456' })).status).toBe(401);
  });
});

describe('retrait d\'un membre', () => {
  it('supprime ses données dans l\'espace, pas son compte', async () => {
    const before = (await T.admin.get(`/api/pedagogy/students/${T.ids.s1}`)).body;
    expect(before.simulations.length).toBeGreaterThan(0);
    expect((await T.coach.delete(`/api/tenant/members/${T.ids.s1}`)).status).toBe(403);
    expect((await O.admin.delete(`/api/tenant/members/${T.ids.s1}`)).status).toBe(404);
    expect((await T.admin.delete(`/api/tenant/members/${T.ids.s1}`)).status).toBe(200);
    const me = (await T.s1.get('/api/auth/me')).body;
    expect(me.role).toBe(null);
    const sup = await import('./helpers.js').then((h) => h.superAgent());
    const users = (await sup.get('/api/super/users?search=s1@ecole-sim')).body;
    expect(users).toHaveLength(1);
    expect((await T.admin.get('/api/pedagogy/stats')).body.totals.simulations).toBe(0);
  });
});

describe('export et conservation', () => {
  it('export CSV réservé aux offres qui l\'incluent', async () => {
    expect((await O.admin.get('/api/pedagogy/stats/export.csv')).status).toBe(403);
    const r = await T.admin.get('/api/pedagogy/stats/export.csv');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/csv');
    expect(r.text).toContain('nom;email;statut');
  });
  it('purge selon la durée de conservation de l\'établissement', async () => {
    const pg = (await import('pg')).default;
    const c = new pg.Client({ connectionString: process.env.DATABASE_OWNER_URL }); await c.connect();
    const sc = (await c.query(`SELECT id FROM scenarios WHERE code='classic' AND tenant_id IS NULL`)).rows[0].id;
    await c.query(`INSERT INTO simulations (tenant_id, student_user_id, scenario_id, level, mode, status, started_at) VALUES ($1,$2,$3,'beginner','text','completed', now() - interval '400 days')`, [O.id, O.ids.s1, sc]);
    await c.query(`UPDATE tenants SET settings = settings || '{"data_retention_days":365}' WHERE id=$1`, [O.id]);
    const n = (await c.query('SELECT purge_expired_data() AS n')).rows[0].n;
    const left = (await c.query(`SELECT count(*)::int AS n FROM simulations WHERE tenant_id=$1 AND started_at < now() - interval '365 days'`, [O.id])).rows[0].n;
    await c.end();
    expect(n).toBeGreaterThanOrEqual(1); expect(left).toBe(0);
  });
});
