/// <reference lib="webworker" />
/**
 * Fil d'exécution séparé pour la voix Piper : le calcul (≈ 1 s par phrase, plusieurs secondes au
 * premier chargement du modèle) ne bloque jamais l'interface ni l'animation de l'avatar.
 * Messages reçus : { id, kind: 'prepare' | 'speak', gender, text? }
 * Messages envoyés : { id, ok: true, audio? } | { id, ok: false, error } | { kind: 'progress', ratio }
 */
import { prepareLocalVoice, synthesizeLocal } from './piperLocal';
import type { VoiceGender } from './speech';

type Req = { id: number; kind: 'prepare' | 'speak'; gender: VoiceGender; text?: string };

self.onmessage = async (e: MessageEvent<Req>) => {
  const { id, kind, gender, text } = e.data;
  try {
    if (kind === 'prepare') {
      await prepareLocalVoice(gender, (p) => self.postMessage({ kind: 'progress', ratio: p.loaded / p.total }));
      self.postMessage({ id, ok: true });
    } else {
      const wav = await (await synthesizeLocal(gender, text ?? '')).arrayBuffer();
      self.postMessage({ id, ok: true, audio: wav }, { transfer: [wav] });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
};
