/**
 * Coaching oral : indicateurs objectifs calculés sur les réponses de l'étudiant, sans IA.
 * - Mots, hésitations (« euh », « du coup », « en fait »… et répétitions « je je »), débit (mots/minute)
 * - Temps de réflexion avant de répondre et durée de parole (mesurés par le navigateur en mode oral)
 * Les conseils sont produits par des règles explicites et seuils documentés ci-dessous.
 * Limite connue : la transcription automatique omet souvent les « euh » : les hésitations sont un minimum.
 */
export interface AnswerMetricsInput { think_ms?: number; speak_ms?: number }
export interface MessageForCoaching { role: 'interviewer' | 'student'; content: string; input_mode?: string; metrics?: AnswerMetricsInput | null }

/** Tics de langage courants à l'oral en français (expressions entières, insensibles à la casse) */
const FILLERS = ['euh', 'heu', 'euhm', 'hum', 'hmm', 'bah', 'ben', 'du coup', 'en fait', 'genre', 'voilà', 'tu vois', 'vous voyez', 'comment dire', 'quoi'];
const FILLER_RE = new RegExp(`(?<![\\p{L}'])(${FILLERS.map((f) => f.replace(/ /g, '\\s+')).join('|')})(?![\\p{L}])`, 'giu');
/** « quoi » n'est un tic qu'en fin de phrase (« c'est intéressant quoi. ») ; ailleurs c'est un vrai mot */
const isFiller = (text: string, idx: number, word: string) => word.toLowerCase() !== 'quoi' || /^\s*([.,!?…]|$)/.test(text.slice(idx + word.length));

export const SLOW_WPM = 95, FAST_WPM = 175, LONG_THINK_S = 6, SHORT_ANSWER_WORDS = 25, LONG_ANSWER_S = 150;

export function answerStats(content: string, metrics?: AnswerMetricsInput | null) {
  const words = (content.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
  let fillers = 0; const found: Record<string, number> = {};
  for (const m of content.matchAll(FILLER_RE)) {
    if (!isFiller(content, m.index ?? 0, m[0])) continue;
    fillers++; const k = m[0].toLowerCase().replace(/\s+/g, ' '); found[k] = (found[k] ?? 0) + 1;
  }
  // Répétitions immédiates d'un mot (« je je », « le le ») : hésitation
  const repeats = (content.match(/(?<![\p{L}])(\p{L}+)[\s,]+\1(?![\p{L}])/giu) ?? []).filter((r) => !/^(nous|vous)\s+\1$/i.test(r)).length;
  const speakMs = metrics?.speak_ms && metrics.speak_ms > 1000 ? metrics.speak_ms : null;
  const wpm = speakMs && words >= 5 ? Math.round(words / (speakMs / 60000)) : null;
  const thinkMs = typeof metrics?.think_ms === 'number' && metrics.think_ms >= 0 ? metrics.think_ms : null;
  return { words, fillers: fillers + repeats, filler_words: found, repeats, wpm, think_s: thinkMs === null ? null : Math.round(thinkMs / 100) / 10, speak_s: speakMs === null ? null : Math.round(speakMs / 1000) };
}

export interface CoachingSummary {
  answers: number; voice_answers: number; avg_words: number; fillers_per_100: number | null;
  top_fillers: { word: string; count: number }[]; avg_wpm: number | null; avg_think_s: number | null;
  short_answers: number; long_answers: number;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

export function oralCoaching(messages: MessageForCoaching[]) {
  const answers: { question: string; answer: string; voice: boolean; stats: ReturnType<typeof answerStats> }[] = [];
  let lastQ = '';
  for (const m of messages) {
    if (m.role === 'interviewer') { lastQ = m.content; continue; }
    answers.push({ question: lastQ, answer: m.content, voice: m.input_mode === 'voice', stats: answerStats(m.content, m.metrics) });
  }
  if (!answers.length) return null;
  const voice = answers.filter((a) => a.voice);
  const totalWords = answers.reduce((a, x) => a + x.stats.words, 0);
  const totalFillers = answers.reduce((a, x) => a + x.stats.fillers, 0);
  const wpms = voice.map((a) => a.stats.wpm).filter((x): x is number => x !== null);
  const thinks = answers.map((a) => a.stats.think_s).filter((x): x is number => x !== null);
  const fillerCounts: Record<string, number> = {};
  for (const a of answers) for (const [k, v] of Object.entries(a.stats.filler_words)) fillerCounts[k] = (fillerCounts[k] ?? 0) + v;
  const summary: CoachingSummary = {
    answers: answers.length,
    voice_answers: voice.length,
    avg_words: Math.round(totalWords / answers.length),
    fillers_per_100: totalWords ? r1((totalFillers / totalWords) * 100) : 0,
    top_fillers: Object.entries(fillerCounts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([word, count]) => ({ word, count })),
    avg_wpm: wpms.length ? Math.round(avg(wpms)!) : null,
    avg_think_s: r1(avg(thinks)),
    short_answers: answers.filter((a) => a.stats.words < SHORT_ANSWER_WORDS).length,
    long_answers: answers.filter((a) => (a.stats.speak_s ?? 0) > LONG_ANSWER_S).length,
  };
  return { summary, answers: answers.map((a) => ({ question: a.question, excerpt: a.answer.slice(0, 160), voice: a.voice, ...a.stats })), tips: coachingTips(summary) };
}


/** Conseils fondés sur des seuils explicites (pas d'IA) ; code = clé de traduction côté interface */
export function coachingTips(s: CoachingSummary) {
  const tips: { code: string; params?: Record<string, string | number> }[] = [];
  if (s.avg_wpm !== null && s.avg_wpm < SLOW_WPM) tips.push({ code: 'slow', params: { wpm: s.avg_wpm } });
  if (s.avg_wpm !== null && s.avg_wpm > FAST_WPM) tips.push({ code: 'fast', params: { wpm: s.avg_wpm } });
  if ((s.fillers_per_100 ?? 0) >= 3) tips.push({ code: 'fillers', params: { rate: s.fillers_per_100 ?? 0, words: s.top_fillers.map((f) => `« ${f.word} »`).join(', ') } });
  if (s.avg_think_s !== null && s.avg_think_s > LONG_THINK_S) tips.push({ code: 'think', params: { s: s.avg_think_s } });
  if (s.short_answers >= Math.max(2, Math.ceil(s.answers / 3))) tips.push({ code: 'short', params: { n: s.short_answers } });
  if (s.long_answers > 0) tips.push({ code: 'long', params: { n: s.long_answers } });
  if (!tips.length) tips.push({ code: 'good' });
  return tips;
}
