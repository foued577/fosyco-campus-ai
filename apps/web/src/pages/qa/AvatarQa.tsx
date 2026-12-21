import { lazy, Suspense, useState } from 'react';
import { speakWithVoice } from '../../lib/piperClient';
import { textToVisemes } from '../../lib/visemes';
import type { AvatarState } from '../../components/Avatar3D';

const Avatar3D = lazy(() => import('../../components/Avatar3D').then((m) => ({ default: m.Avatar3D })));
const PERSONAS = [
  { id: 'claire', gender: 'female' as const }, { id: 'helene', gender: 'female' as const },
  { id: 'karim', gender: 'male' as const }, { id: 'samuel', gender: 'male' as const },
];
const STATES: AvatarState[] = ['idle', 'listening', 'thinking', 'speaking'];
const PHRASE = 'Bonjour, je suis votre conseiller. Pourriez-vous me présenter votre parcours, et expliquer pourquoi vous avez choisi cette formation en France ?';
/** Voix candidates : féminine (siwis) et locuteurs masculins de MLS repérés par la hauteur de voix */
const VOICES = [
  { label: 'Féminine – siwis', voice: 'fr_FR-siwis-medium' as const, speaker: 0 },
  ...[0, 5, 6, 13, 16].map((n) => ({ label: `Masculine – MLS ${n}`, voice: 'fr_FR-mls-medium' as const, speaker: n })),
];

function VoicePanel() {
  const [busy, setBusy] = useState<string | null>(null);
  const play = async (v: (typeof VOICES)[number], length: number) => {
    const key = `${v.label}-${length}`; setBusy(key);
    try {
      const data = await speakWithVoice(v.voice, v.speaker, PHRASE, length);
      const ctx = new AudioContext(); await ctx.resume(); const buf = await ctx.decodeAudioData(data);
      const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start();
      // Libère le bouton à la fin de la phrase, même si la lecture a été bloquée par le navigateur
      setTimeout(() => { ctx.close(); setBusy(null); }, buf.duration * 1000 + 300);
    } catch (e) { console.warn('[QA] voix', e); setBusy(null); }
  };
  return (
    <section className="mt-6 rounded-[22px] bg-white/5 p-4" data-qa="voices">
      <h2 className="mb-1 font-bold">Écoute des voix</h2>
      <p className="mb-3 text-sm text-paper/70">« {PHRASE} » — premier essai d'une voix : quelques secondes de téléchargement.</p>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {VOICES.map((v) => (
          <li key={v.label} className="flex items-center justify-between gap-2 rounded bg-white/5 px-3 py-2">
            <span>{v.label}</span>
            <span className="flex gap-2">
              {[1, 1.15].map((len) => (
                <button key={len} disabled={busy !== null} onClick={() => play(v, len)} data-qa={`voice-${v.voice}-${v.speaker}-${len}`}
                  className="rounded bg-paper px-2 py-1 text-sm text-ink disabled:opacity-40">
                  {busy === `${v.label}-${len}` ? '…' : len === 1 ? 'Écouter' : 'Plus posé'}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Page de contrôle qualité des avatars (rendu, posture, lèvres simulées).
 * Disponible uniquement sur les adresses de prévisualisation Cloudflare et en local, jamais en production.
 */
export default function AvatarQa() {
  const [state, setState] = useState<AvatarState>('speaking');
  const [only, setOnly] = useState<string | null>(null);
  // Niveau sonore simulé : syllabes irrégulières, comme une voix
  const level = () => { const t = performance.now() / 1000; return Math.max(0, Math.sin(t * 9) * 0.5 + Math.sin(t * 3.3) * 0.35 + 0.15); };
  const list = only ? PERSONAS.filter((p) => p.id === only) : PERSONAS;
  // Visèmes simulés : la phrase de test, environ 11 sons par seconde, bouche au repos dans les creux
  const [question, setQuestion] = useState(false);
  const seq = textToVisemes(PHRASE);
  const viseme = () => { const t = performance.now() / 1000; return level() < 0.12 ? -1 : seq[Math.floor(t * 11) % seq.length]; };
  return (
    <main className="min-h-dvh bg-[#0f1830] p-4 text-paper">
      <div className="mb-3 flex flex-wrap gap-2" data-qa="controls">
        {STATES.map((s) => <button key={s} data-qa={`state-${s}`} onClick={() => setState(s)} className={`rounded px-3 py-1 ${s === state ? 'bg-paper text-ink' : 'bg-white/10'}`}>{s}</button>)}
        <button onClick={() => setOnly(null)} className="rounded bg-white/10 px-3 py-1">tous</button>
        {[0, 1, 2].map((g) => <button key={g} data-qa={`gesture-${g}`} onClick={() => { (window as { __FOSYCO_QA_GESTURE?: number }).__FOSYCO_QA_GESTURE = g; }} className="rounded bg-white/10 px-3 py-1">{['geste auto', 'geste tenu', 'paumes ouvertes'][g]}</button>)}
        <button data-qa="question" onClick={() => setQuestion((q) => !q)} className={`rounded px-3 py-1 ${question ? 'bg-paper text-ink' : 'bg-white/10'}`}>question</button>
        {PERSONAS.map((p) => <button key={p.id} data-qa={`only-${p.id}`} onClick={() => setOnly(p.id)} className="rounded bg-white/10 px-3 py-1">{p.id}</button>)}
      </div>
      <div className={`grid gap-3 ${only ? 'grid-cols-1' : 'grid-cols-2 lg:grid-cols-4'}`}>
        {list.map((p) => (
          <div key={p.id} className={`relative overflow-hidden rounded-[22px] bg-gradient-to-b from-[#24325f] to-[#14213d] ${only ? 'h-[80vh]' : 'h-[46vh]'}`}>
            <Suspense fallback={null}>
              <Avatar3D persona={p} state={state} level={level} viseme={viseme} question={() => question} onError={() => console.warn('[QA] avatar en échec', p.id)} />
            </Suspense>
            <span className="absolute bottom-2 left-3 font-bold">{p.id}</span>
          </div>
        ))}
      </div>
      <VoicePanel />
    </main>
  );
}
