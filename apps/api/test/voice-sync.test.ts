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

import { SpeechDetector, VAD, encodeWav } from '../../web/src/lib/handsfree';

describe('mains libres : détection de la parole', () => {
  const F = 43; // durée d'une trame (ms)
  const run = (d: SpeechDetector, frames: number, rms: number, playback = false) => {
    const evs: string[] = [];
    for (let i = 0; i < frames; i++) { const e = d.frame(rms, F, playback, true); if (e) evs.push(e); }
    return evs;
  };
  it('démarre sur la voix, s\'arrête après le silence', () => {
    const d = new SpeechDetector(); run(d, 20, 0.004); d.listen();
    expect(run(d, 2, 0.004)).toEqual([]);
    expect(run(d, 5, 0.1)).toEqual(['start']);
    expect(run(d, 20, 0.1)).toEqual([]);
    const tail = run(d, Math.ceil(VAD.silenceMs / F) + 1, 0.003);
    expect(tail).toEqual(['end']);
  });
  it('ignore un bruit bref (toux, clic)', () => {
    const d = new SpeechDetector(); d.listen();
    expect(run(d, 4, 0.2)).toEqual(['start']);
    expect(run(d, Math.ceil(VAD.silenceMs / F) + 1, 0.002)).toEqual(['discard']);
  });
  it('au repos, ne capture rien ; pendant la voix de l\'avatar, seule une parole franche et prolongée coupe la parole', () => {
    const d = new SpeechDetector();
    expect(run(d, 30, 0.1)).toEqual([]);
    expect(run(d, 30, 0.04, true)).toEqual([]);          // écho résiduel de l'avatar : ignoré
    expect(run(d, 12, 0.15, true)).toEqual(['barge']);  // l'étudiant parle franchement
  });
  it('le seuil suit le bruit de fond', () => {
    const d = new SpeechDetector(); run(d, 200, 0.012);
    d.listen();
    expect(run(d, 10, 0.03)).toEqual([]); // juste au-dessus d'un fond bruyant : pas de déclenchement
    expect(run(d, 5, 0.12)).toEqual(['start']);
  });
  it('encode un WAV 16 kHz mono valide', async () => {
    const x = new Float32Array(48000).map((_, i) => Math.sin(i / 10) * 0.5);
    const wav = encodeWav([x.subarray(0, 24000), x.subarray(24000)], 48000, 16000);
    const b = new DataView(await wav.arrayBuffer());
    expect(String.fromCharCode(b.getUint8(0), b.getUint8(1), b.getUint8(2), b.getUint8(3))).toBe('RIFF');
    expect(b.getUint32(24, true)).toBe(16000);
    expect(b.getUint32(40, true)).toBe(16000 * 2);
    expect(wav.type).toBe('audio/wav');
  });
});

import { VISEMES, textToVisemes, visemeTrack } from '../../web/src/lib/visemes';

describe('visèmes (forme de la bouche)', () => {
  const names = (t: string) => textToVisemes(t).map((i) => VISEMES[i].slice(9));
  it('lèvres fermées sur m/b/p, arrondies sur « ou », dents sur « f/v »', () => {
    expect(names('mot')).toEqual(['PP', 'O']);
    expect(names('vous')).toEqual(['FF', 'U']);
    expect(names('France')).toEqual(['FF', 'RR', 'aa', 'nn', 'SS']);
    expect(names('bonjour')).toEqual(['PP', 'O', 'nn', 'CH', 'U', 'RR']);
  });
  it('répartit les visèmes sur les seuls passages voisés', () => {
    const env = new Float32Array(100); env.fill(0.3, 20, 60);
    const tr = visemeTrack('papa', env);
    expect(tr[10]).toBe(-1); expect(tr[80]).toBe(-1);
    expect(VISEMES[tr[20]]).toBe('AA_VI_01_PP');
    expect(VISEMES[tr[59]]).toBe('AA_VI_10_aa');
    expect(new Set([...tr.slice(20, 60)]).size).toBe(2);
  });
});
