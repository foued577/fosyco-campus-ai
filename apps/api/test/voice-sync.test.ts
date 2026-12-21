/**
 * Voix de l'avatar : découpage du texte en flux, enveloppe de synchronisation labiale et correctifs
 * de la bibliothèque Piper (src de l'application web, testés ici avec le reste de la suite).
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { envelope, nextCut } from '../../web/src/lib/speech';
import { patchPiper } from '../../web/vite.config';

/** Simule un flux : renvoie les segments dans l'ordre où la voix les recevrait */
function segments(text: string, chunk = 3, eagerFirst = true) {
  let pending = '', out: string[] = [];
  const take = (final: boolean) => {
    for (;;) {
      const at = nextCut(pending, final, eagerFirst && out.length === 0);
      if (at < 0) break;
      const seg = pending.slice(0, at).trim(); pending = pending.slice(at);
      if (/\p{L}/u.test(seg)) out.push(seg);
    }
  };
  for (let i = 0; i < text.length; i += chunk) { pending += text.slice(i, i + chunk); take(false); }
  take(true);
  return out;
}

describe('découpage du texte pour la voix', () => {
  it('commence dès la première proposition, puis par phrases entières', () => {
    const s = segments('Bonjour Karim, je suis Hélène, votre conseillère. Pourquoi la France ? Parlez-moi de votre projet.');
    // « Bonjour Karim, » (14 caractères) est trop court pour un segment : on va jusqu'à la proposition suivante
    expect(s[0]).toBe('Bonjour Karim, je suis Hélène,');
    expect(s.slice(1)).toEqual(['votre conseillère.', 'Pourquoi la France ?', 'Parlez-moi de votre projet.']);
  });
  it('ne coupe pas les nombres décimaux ni une ponctuation encore incomplète', () => {
    expect(nextCut('Votre moyenne de 13.5 sur', false, false)).toBe(-1);
    expect(nextCut('Très bien.', false, false)).toBe(-1); // la suite du flux peut être « .. »
    expect(nextCut('Très bien... Et ensuite', false, false)).toBe('Très bien...'.length);
  });
  it('coupe une phrase très longue à une proposition', () => {
    const long = 'Dans le cadre de votre projet, ' + 'vous expliquez vouloir étudier la gestion, '.repeat(5) + 'ce qui est cohérent. Suite';
    const at = nextCut(long, false, false);
    expect(at).toBeGreaterThan(60); expect(at).toBeLessThan(long.indexOf('cohérent'));
    expect(long.slice(0, at).trim().endsWith(',')).toBe(true);
  });
  it('restitue tout le texte, sans perte ni doublon', () => {
    const t = 'Bien, merci. Pouvez-vous préciser : quel master, et dans quelle ville ? Prenez votre temps';
    expect(segments(t, 1).join(' ').replace(/\s+/g, ' ')).toBe(t);
    expect(segments(t, 7, false).join(' ').replace(/\s+/g, ' ')).toBe(t);
  });
});

describe('enveloppe de synchronisation labiale', () => {
  it('suit le niveau du son, 100 valeurs par seconde', () => {
    const rate = 22050, x = new Float32Array(rate); // 1 s : silence puis son
    for (let i = rate / 2; i < rate; i++) x[i] = Math.sin(i / 5) * 0.2;
    const env = envelope({ sampleRate: rate, length: x.length, getChannelData: () => x });
    expect(env.length).toBe(100);
    expect(env[10]).toBe(0);
    expect(env[80]).toBeGreaterThan(0.5);
  });
});

describe('correctifs de piper-tts-web', () => {
  const rel = 'node_modules/@mintplex-labs/piper-tts-web/dist/piper-tts-web.js';
  const file = ['../../web/', '../../../'].map((d) => fileURLToPath(new URL(d + rel, import.meta.url))).find(existsSync)!;
  const lib = readFileSync(file, 'utf8');
  it('s’appliquent à la version installée', () => {
    const code = patchPiper(lib);
    expect(code).toContain('globalThis.__FOSYCO_PHONEMIZER ??=');
    expect(code).toContain('globalThis.__FOSYCO_PHONEMIZE_DONE = resolve;\n    module.callMain([');
    expect(code).toContain('__FOSYCO_PIPER_SPEAKER');
  });
  it('échouent bruyamment si la bibliothèque change', () => {
    expect(() => patchPiper(lib.replace('const speakerId = 0;', ''))).toThrow(/locuteur/);
  });
});
