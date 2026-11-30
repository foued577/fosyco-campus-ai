import { lazy, Suspense, useState } from 'react';
import type { AvatarState } from '../../components/Avatar3D';

const Avatar3D = lazy(() => import('../../components/Avatar3D').then((m) => ({ default: m.Avatar3D })));
const PERSONAS = [
  { id: 'claire', gender: 'female' as const }, { id: 'helene', gender: 'female' as const },
  { id: 'karim', gender: 'male' as const }, { id: 'samuel', gender: 'male' as const },
];
const STATES: AvatarState[] = ['idle', 'listening', 'thinking', 'speaking'];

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
  return (
    <main className="min-h-dvh bg-[#0f1830] p-4 text-paper">
      <div className="mb-3 flex flex-wrap gap-2" data-qa="controls">
        {STATES.map((s) => <button key={s} data-qa={`state-${s}`} onClick={() => setState(s)} className={`rounded px-3 py-1 ${s === state ? 'bg-paper text-ink' : 'bg-white/10'}`}>{s}</button>)}
        <button onClick={() => setOnly(null)} className="rounded bg-white/10 px-3 py-1">tous</button>
        {PERSONAS.map((p) => <button key={p.id} data-qa={`only-${p.id}`} onClick={() => setOnly(p.id)} className="rounded bg-white/10 px-3 py-1">{p.id}</button>)}
      </div>
      <div className={`grid gap-3 ${only ? 'grid-cols-1' : 'grid-cols-2 lg:grid-cols-4'}`}>
        {list.map((p) => (
          <div key={p.id} className={`relative overflow-hidden rounded-[22px] bg-gradient-to-b from-[#24325f] to-[#14213d] ${only ? 'h-[80vh]' : 'h-[46vh]'}`}>
            <Suspense fallback={null}>
              <Avatar3D persona={p} state={state} level={level} onError={() => console.warn('[QA] avatar en échec', p.id)} />
            </Suspense>
            <span className="absolute bottom-2 left-3 font-bold">{p.id}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
