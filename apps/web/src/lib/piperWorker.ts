/// <reference lib="webworker" />
/**
 * Fil d'exécution séparé pour la voix Piper : le calcul (≈ 1 s par phrase, plusieurs secondes au
 * premier chargement du modèle) ne bloque jamais l'interface ni l'animation de l'avatar.
 * Messages reçus : { id, kind: 'prepare' | 'speak', gender, text? }
 * Messages envoyés : { id, ok: true, audio? } | { id, ok: false, error } | { kind: 'progress', ratio }
 */
import { prepareLocalVoice, synthesizeLocal, synthesizeWith } from './piperLocal';
import type { VoiceGender } from './speech';

type Req = { id: number; kind: 'prepare' | 'speak' | 'speakWith'; gender: VoiceGender; text?: string;
  /** Diagnostic (choix des voix) : modèle, locuteur et débit précis */
  voice?: 'fr_FR-siwis-medium' | 'fr_FR-mls-medium'; speaker?: number; length?: number };

self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, kind, gender, text, voice, speaker, length } = e.data;
  try {
    if (kind === 'prepare') {
      await prepareLocalVoice(gender, (p) => self.postMessage({ kind: 'progress', ratio: p.loaded / p.total }));
      self.postMessage({ id, ok: true });
    } else {
      const blob = kind === 'speakWith' && voice
        ? await synthesizeWith(voice, speaker ?? 0, text ?? '', length ?? 1)
        : await synthesizeLocal(gender, text ?? '');
      const wav = await blob.arrayBuffer();
      self.postMessage({ id, ok: true, audio: wav }, { transfer: [wav] });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
