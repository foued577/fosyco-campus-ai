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

/**
 * Une seule synthèse à la fois : ONNX Runtime n'accepte pas deux calculs simultanés sur une session.
 * Les demandes (envoyées d'avance par l'interface) sont traitées dans l'ordre d'arrivée.
 */
let chain: Promise<void> = Promise.resolve();

self.onmessage = (e: MessageEvent<Req>) => { chain = chain.then(() => handle(e.data)); };

async function handle({ id, kind, gender, text, voice, speaker, length }: Req) {
  try {
    if (kind === 'prepare') {
      await prepareLocalVoice(gender, (p) => self.postMessage({ kind: 'progress', ratio: p.loaded / p.total }));
      // Premier calcul « à vide » : initialise le phonémiseur et ONNX Runtime, la première vraie phrase est rapide
      await synthesizeLocal(gender, 'Bonjour.').catch(() => {});
      self.postMessage({ id, ok: true });
    } else {
      const t0 = performance.now();
      const blob = kind === 'speakWith' && voice
        ? await synthesizeWith(voice, speaker ?? 0, text ?? '', length ?? 1)
        : await synthesizeLocal(gender, text ?? '');
      const wav = await blob.arrayBuffer();
      const ms = Math.round(performance.now() - t0), audioMs = Math.round(((wav.byteLength - 44) / 2 / 22050) * 1000);
      // Diagnostic : rapport calcul / durée du son (< 1 : plus rapide que la parole)
      console.debug(`[FoSyCo] voix : ${ms} ms de calcul pour ${audioMs} ms de parole`);
      self.postMessage({ id, ok: true, audio: wav }, { transfer: [wav] });
    }
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) });
  }
}
