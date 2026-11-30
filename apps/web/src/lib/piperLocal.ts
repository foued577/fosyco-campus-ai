/**
 * Voix Piper exécutée dans le navigateur (WebAssembly + ONNX Runtime), sans serveur.
 * Mêmes voix qu'en local : fr_FR-siwis-medium (CC BY 4.0) et fr_FR-gilles-low (CC0).
 * Le modèle (≈ 30 à 60 Mo) est téléchargé une seule fois depuis Hugging Face puis conservé dans
 * le stockage privé du navigateur (OPFS). Les moteurs WebAssembly sont servis par notre domaine
 * (/tts/…), copiés depuis node_modules au moment du build (vite.config.ts).
 * Module chargé à la demande : il n'alourdit pas l'application pour le mode texte.
 */
import { TtsSession } from '@mintplex-labs/piper-tts-web';
import type { VoiceGender } from './speech';

export const LOCAL_VOICES: Record<VoiceGender, 'fr_FR-siwis-medium' | 'fr_FR-gilles-low'> = {
  female: 'fr_FR-siwis-medium',
  male: 'fr_FR-gilles-low',
};
const WASM_PATHS = {
  onnxWasm: '/tts/ort/',
  piperData: '/tts/piper/piper_phonemize.data',
  piperWasm: '/tts/piper/piper_phonemize.wasm',
};

export type Progress = { loaded: number; total: number };

let current: { voice: string; session: Promise<TtsSession> } | null = null;

/** Prépare (télécharge si nécessaire) la voix ; la promesse se résout quand elle est prête. */
export function prepareLocalVoice(gender: VoiceGender, onProgress?: (p: Progress) => void): Promise<TtsSession> {
  const voice = LOCAL_VOICES[gender];
  if (current?.voice === voice) return current.session;
  // La bibliothèque réutilise une instance unique même si la voix change : on la réinitialise.
  (TtsSession as unknown as { _instance: TtsSession | null })._instance = null;
  const session = TtsSession.create({
    voiceId: voice,
    wasmPaths: WASM_PATHS,
    progress: (p: { url: string; loaded: number; total: number }) => {
      if (p.url.endsWith('.onnx') && p.total > 0) onProgress?.({ loaded: p.loaded, total: p.total });
    },
  });
  current = { voice, session };
  session.catch(() => { if (current?.session === session) current = null; });
  return session;
}

/** Synthèse d'une phrase : renvoie un WAV. */
export async function synthesizeLocal(gender: VoiceGender, text: string): Promise<Blob> {
  const session = await prepareLocalVoice(gender);
  return session.predict(text);
}
