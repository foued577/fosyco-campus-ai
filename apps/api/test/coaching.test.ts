import { describe, expect, it } from 'vitest';
import { answerStats, coachingTips, oralCoaching } from '../src/lib/coaching.js';
import { timing } from '../src/ai/engine.js';

describe('coaching oral', () => {
  it('compte mots, hésitations et répétitions', () => {
    const s = answerStats('Euh, du coup je je voudrais en fait étudier à Lyon, quoi.', { speak_ms: 6000, think_ms: 1500 });
    expect(s.words).toBe(12);
    expect(s.filler_words).toEqual({ euh: 1, 'du coup': 1, 'en fait': 1, quoi: 1 });
    expect(s.repeats).toBe(1);
    expect(s.fillers).toBe(5);
    expect(s.wpm).toBe(120);
    expect(s.think_s).toBe(1.5);
  });
  it('« quoi » au milieu de la phrase n\'est pas un tic ; « nous nous » n\'est pas une répétition', () => {
    const s = answerStats('Je sais quoi faire et nous nous organisons.');
    expect(s.fillers).toBe(0);
  });
  it('sans mesure de durée (mode texte) : pas de débit', () => {
    expect(answerStats('Bonjour à tous').wpm).toBeNull();
  });
  it('conseils selon des seuils explicites', () => {
    const c = oralCoaching([
      { role: 'interviewer', content: 'Présentez-vous.' },
      { role: 'student', content: 'Euh euh oui, je viens du Sénégal et je veux étudier.', input_mode: 'voice', metrics: { think_ms: 9000, speak_ms: 9000 } },
      { role: 'interviewer', content: 'Pourquoi la France ?' },
      { role: 'student', content: 'Bah parce que.', input_mode: 'voice', metrics: { think_ms: 8000, speak_ms: 3000 } },
    ])!;
    const codes = c.tips.map((t) => t.code);
    expect(codes).toEqual(expect.arrayContaining(['slow', 'fillers', 'think', 'short']));
    expect(coachingTips({ ...c.summary, avg_wpm: 140, fillers_per_100: 0, avg_think_s: 2, short_answers: 0, long_answers: 0 }).map((t) => t.code)).toEqual(['good']);
  });
});

describe('durée de l\'entretien', () => {
  it('budget selon le niveau et temps écoulé', () => {
    const started = new Date(Date.now() - 16 * 60_000).toISOString();
    const t = timing({ sim: { level: 'beginner', started_at: started } as never });
    expect(t.budget).toBe(15); expect(Math.round(t.elapsed)).toBe(16);
  });
});
