import http from 'node:http';

/**
 * FAUX serveur Ollama — UTILISÉ UNIQUEMENT PAR LES TESTS AUTOMATISÉS.
 * Il imite le protocole de l'API Ollama pour vérifier le moteur de bout en bout
 * (streaming NDJSON, sorties JSON). L'application en production n'utilise jamais ce fichier.
 */
export interface FakeOllama { requests: any[]; mode: 'ok' | 'down' | 'bad_json'; close: () => Promise<void> }

export async function startFakeOllama(port: number): Promise<FakeOllama> {
  const state: FakeOllama = { requests: [], mode: 'ok', close: async () => {} };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'qwen2.5:7b-instruct' }] })); return; }
      if (state.mode === 'down') { res.statusCode = 500; res.end('{"error":"down"}'); return; }
      const j = JSON.parse(body); state.requests.push(j);
      const msgs = j.messages as { role: string; content: string }[];
      if (j.format) {
        if (state.mode === 'bad_json') { res.end(JSON.stringify({ message: { content: 'pas du json' }, done: true })); return; }
        const isEval = JSON.stringify(j.format).includes('criteria');
        const prompt = msgs[0].content;
        const studentLines = [...prompt.matchAll(/ÉTUDIANT : (.+)/g)].map((m) => m[1]);
        const realQuote = (studentLines[0] ?? '').split(' ').slice(0, 8).join(' ');
        const content = isEval ? {
          criteria: ['presentation', 'background_coherence', 'study_project', 'motivation', 'professional_project', 'oral_expression', 'argumentation', 'clarity', 'responsiveness']
            .map((key, i) => ({ key, score: 50 + i * 5, assessed: key !== 'professional_project', justification: `Justification ${key}`,
              evidence: i === 0 ? [realQuote, 'citation totalement inventée par le modèle'] : [realQuote] })),
          strengths: [{ point: 'Présentation claire', evidence: realQuote }],
          weaknesses: [{ point: 'Manque d\'exemples', evidence: 'phrase que l\'étudiant n\'a jamais dite' }],
          answers_to_improve: [{ question: 'Q', answer_excerpt: realQuote, issue: 'Trop vague', suggested_rephrasing: 'Reformulation' }, { question: 'Q2', answer_excerpt: 'inventé de toutes pièces ici', issue: 'x', suggested_rephrasing: 'y' }],
          personalized_advice: ['Conseil 1'], progression_plan: [{ step: 'Étape 1', exercise: 'Exercice 1' }],
          summary: 'Résumé', overall_score: 100,
        } : {
          overview: 'Parcours en gestion, projet en informatique.', transitions: [{ from: 'Gestion', to: 'Informatique', note: 'Changement de domaine à expliquer' }],
          coherence_points: ['Intérêt pour le numérique'], to_clarify: ['Pourquoi ce changement ?'], likely_questions: ['Pourquoi l\'informatique ?'], improvement_tips: ['Préparer un exemple'],
        };
        res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(content) }, done: true, eval_count: 100, prompt_eval_count: 200 }));
        return;
      }
      const last = msgs[msgs.length - 1].content;
      const closing = last.includes('[Consigne du simulateur]');
      const text = closing ? 'Merci pour cet échange, l\'entretien est terminé. <<FIN>>'
        : last.includes('[Début de la simulation]') ? 'Bonjour, je suis votre interlocuteur. Pourriez-vous vous présenter ?'
        : `Merci. Pouvez-vous préciser ce point ?`;
      res.setHeader('content-type', 'application/x-ndjson');
      // Découpe volontairement le marqueur de fin entre plusieurs morceaux
      const pieces = text.match(/.{1,3}/gs) ?? [];
      for (const p of pieces) res.write(JSON.stringify({ message: { role: 'assistant', content: p }, done: false }) + '\n');
      res.end(JSON.stringify({ message: { content: '' }, done: true, eval_count: 20, prompt_eval_count: 300 }) + '\n');
    });
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  state.close = () => new Promise((r) => server.close(() => r()));
  return state;
}
