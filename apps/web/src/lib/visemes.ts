/**
 * Formes de bouche (visèmes) pour la synchronisation labiale, à partir du texte français prononcé.
 * Les 15 visèmes sont ceux des personnages Rocketbox (norme Oculus) : sil, PP, FF, TH, DD, kk, CH, SS,
 * nn, RR, aa, E, I, O, U. La correspondance lettres → sons est une approximation volontairement simple
 * du français (lettres muettes finales, voyelles nasales, digrammes courants) : elle suffit à donner la
 * bonne forme de bouche (lèvres fermées sur « m/b/p », arrondies sur « ou/o », dents sur « f/v »…).
 * Les visèmes sont ensuite répartis sur les passages réellement voisés du son (enveloppe).
 */
export const VISEMES = ['AA_VI_01_PP', 'AA_VI_02_FF', 'AA_VI_03_TH', 'AA_VI_04_DD', 'AA_VI_05_KK', 'AA_VI_06_CH', 'AA_VI_07_SS',
  'AA_VI_08_nn', 'AA_VI_09_RR', 'AA_VI_10_aa', 'AA_VI_11_E', 'AA_VI_12_I', 'AA_VI_13_O', 'AA_VI_14_U'] as const;
export type Viseme = 'PP' | 'FF' | 'TH' | 'DD' | 'KK' | 'CH' | 'SS' | 'nn' | 'RR' | 'aa' | 'E' | 'I' | 'O' | 'U';
const INDEX: Record<Viseme, number> = { PP: 0, FF: 1, TH: 2, DD: 3, KK: 4, CH: 5, SS: 6, nn: 7, RR: 8, aa: 9, E: 10, I: 11, O: 12, U: 13 };
export const isVowel = (i: number) => i >= INDEX.aa;

/** Règles ordonnées (les plus longues d'abord) : motif → visèmes */
const RULES: [RegExp, Viseme[]][] = [
  [/^eau/, ['O']], [/^au/, ['O']], [/^oi/, ['U', 'aa']], [/^ou|^où/, ['U']],
  [/^(ain|ein|aim)(?![aeiouyéèê])/, ['E', 'nn']], [/^(in|im|un|um)(?![aeiouyéèênm])/, ['E', 'nn']],
  [/^(an|am|en|em)(?![aeiouyéèênm])/, ['aa', 'nn']], [/^(on|om)(?![aeiouyéèênm])/, ['O', 'nn']],
  [/^(ai|ei|è|ê|ë|é)/, ['E']], [/^ch/, ['CH']], [/^gn/, ['nn']], [/^qu/, ['KK']], [/^ph/, ['FF']], [/^th/, ['DD']],
  [/^ç/, ['SS']], [/^c(?=[eiéèêy])/, ['SS']], [/^g(?=[eiéèêy])/, ['CH']],
  [/^[aàâ]/, ['aa']], [/^e/, ['E']], [/^[iîïy]/, ['I']], [/^[oô]/, ['O']], [/^[uùûü]/, ['U']],
  [/^[pbm]/, ['PP']], [/^[fv]/, ['FF']], [/^[td]/, ['DD']], [/^[nl]/, ['nn']], [/^[sz]/, ['SS']], [/^x/, ['KK', 'SS']],
  [/^[ckgq]/, ['KK']], [/^j/, ['CH']], [/^r/, ['RR']], [/^w/, ['U']], [/^h/, []],
];

/** Suite de visèmes d'un texte (indices dans VISEMES) */
export function textToVisemes(text: string): number[] {
  const out: number[] = [];
  for (const raw of text.toLowerCase().match(/[\p{L}]+/gu) ?? []) {
    // Lettres finales muettes courantes en français (« vous », « petit », « grande », « grands »)
    // (« -ce » et « -ge » gardent leur son doux : « France » → « Frans », « âge » → « âj »)
    let w = raw;
    if (raw.length > 2) w = /[cg]es?$/u.test(raw) ? raw.replace(/c(es|e)$/u, 's').replace(/g(es|e)$/u, 'j') : raw.replace(/(es|e|s|t|d|x|z)$/u, '');
    if (!w) w = raw;
    while (w.length) {
      const rule = RULES.find(([re]) => re.test(w));
      if (!rule) { w = w.slice(1); continue; }
      const m = w.match(rule[0])![0];
      for (const v of rule[1]) out.push(INDEX[v]);
      w = w.slice(Math.max(1, m.length));
    }
  }
  return out;
}

/**
 * Répartit les visèmes sur les trames voisées de l'enveloppe (100 trames par seconde).
 * Les voyelles durent plus longtemps que les consonnes. Trame non voisée : -1 (bouche au repos).
 */
export function visemeTrack(text: string, env: Float32Array, voiced = 0.06): Int8Array {
  const track = new Int8Array(env.length).fill(-1);
  const seq = textToVisemes(text);
  const frames: number[] = [];
  for (let i = 0; i < env.length; i++) if (env[i] > voiced) frames.push(i);
  if (!seq.length || !frames.length) return track;
  const weights = seq.map((v) => (isVowel(v) ? 1.7 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0, k = 0;
  for (let f = 0; f < frames.length; f++) {
    const pos = ((f + 0.5) / frames.length) * total;
    while (k < seq.length - 1 && acc + weights[k] < pos) { acc += weights[k]; k++; }
    track[frames[f]] = seq[k];
  }
  return track;
}

