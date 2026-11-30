/**
 * Côté interface : dialogue avec le fil Piper (piperWorker.ts). Un seul fil pour toute la session.
 */
import type { VoiceGender } from './speech';

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: ArrayBuffer | undefined) => void; reject: (e: Error) => void }>();
let progressListener: ((ratio: number) => void) | null = null;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./piperWorker.ts', import.meta.url), { type: 'module', name: 'fosyco-voix' });
  worker.onmessage = (e: MessageEvent<{ id?: number; ok?: boolean; audio?: ArrayBuffer; error?: string; kind?: string; ratio?: number }>) => {
    const m = e.data;
    if (m.kind === 'progress') { progressListener?.(m.ratio ?? 0); return; }
    const p = pending.get(m.id!); if (!p) return;
    pending.delete(m.id!);
    if (m.ok) p.resolve(m.audio); else p.reject(new Error(m.error ?? 'tts_worker'));
  };
  worker.onerror = (e) => {
    console.warn('[FoSyCo] voix : le fil de calcul a échoué', e.message);
    for (const p of pending.values()) p.reject(new Error('tts_worker'));
    pending.clear(); worker?.terminate(); worker = null;
  };
  return worker;
}

function call(kind: 'prepare' | 'speak' | 'speakWith', gender: VoiceGender, text?: string, extra: Record<string, unknown> = {}) {
  const id = ++seq;
  return new Promise<ArrayBuffer | undefined>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, kind, gender, text, ...extra });
  });
}

export async function prepareVoice(gender: VoiceGender, onProgress?: (ratio: number) => void) {
  progressListener = onProgress ?? null;
  await call('prepare', gender);
  progressListener = null;
}
export async function speakToWav(gender: VoiceGender, text: string): Promise<ArrayBuffer> {
  const audio = await call('speak', gender, text);
  if (!audio) throw new Error('tts_empty');
  return audio;
}

/** Écoute comparative des voix (page de contrôle qualité) */
export async function speakWithVoice(voice: 'fr_FR-siwis-medium' | 'fr_FR-mls-medium', speaker: number, text: string, length = 1): Promise<ArrayBuffer> {
  const audio = await call('speakWith', 'male', text, { voice, speaker, length });
  if (!audio) throw new Error('tts_empty');
  return audio;
}
