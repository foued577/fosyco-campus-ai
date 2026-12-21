/**
 * Conversation « mains libres » : le micro reste ouvert pendant l'entretien et détecte la parole.
 * - En attente de réponse : la capture démarre dès que l'étudiant parle (avec les 0,4 s qui précèdent,
 *   pour ne pas couper le premier mot) et s'arrête après un silence (1,6 s par défaut).
 * - Pendant que l'interlocuteur parle : si l'étudiant parle franchement (seuil plus haut et plus long,
 *   pour ne pas réagir à l'écho de la voix de l'avatar), on le signale (« couper la parole »).
 * Le son capturé est rendu en WAV 16 kHz mono (format accepté par la transcription) ; rien n'est
 * conservé dans le navigateur ni envoyé ailleurs qu'à la transcription de l'étudiant.
 */

/** Paramètres de détection (niveaux RMS du signal micro, 0..1) */
export const VAD = {
  minStart: 0.018, startFactor: 3.2, startMs: 120,
  minBarge: 0.06, bargeFactor: 6, bargeMs: 380,
  endFactor: 2, minEnd: 0.012, silenceMs: 1600,
  minSpeechMs: 450, maxCaptureMs: 120_000, prerollMs: 400,
} as const;

export type MicMode = 'idle' | 'waiting' | 'capturing';

/**
 * Détecteur de parole pur (sans audio), testable : reçoit le niveau de chaque trame et sa durée.
 * Renvoie l'événement éventuel de cette trame.
 */
export class SpeechDetector {
  floor = 0.008;
  mode: MicMode = 'idle';
  private above = 0;
  private speechMs = 0;
  private silent = 0;
  private captured = 0;
  silenceMs: number = VAD.silenceMs;

  thresholds() {
    return {
      start: Math.max(VAD.minStart, this.floor * VAD.startFactor),
      barge: Math.max(VAD.minBarge, this.floor * VAD.bargeFactor),
      end: Math.max(VAD.minEnd, this.floor * VAD.endFactor),
    };
  }
  listen() { if (this.mode !== 'capturing') { this.mode = 'waiting'; this.above = 0; } }
  pause() { this.mode = 'idle'; this.above = 0; this.speechMs = 0; this.silent = 0; this.captured = 0; }

  /**
   * @param rms niveau de la trame ; @param ms durée de la trame ; @param playback l'interlocuteur parle
   * @returns 'start' (capture commencée), 'barge' (l'étudiant coupe la parole, capture commencée),
   *          'end' (réponse terminée), 'discard' (bruit bref ignoré), ou null
   */
  frame(rms: number, ms: number, playback: boolean, bargeIn: boolean): 'start' | 'barge' | 'end' | 'discard' | null {
    const th = this.thresholds();
    if (this.mode === 'capturing') {
      this.captured += ms;
      if (rms >= th.end) { this.speechMs += ms; this.silent = 0; } else this.silent += ms;
      if (this.silent >= this.silenceMs || this.captured >= VAD.maxCaptureMs) {
        const ok = this.speechMs >= VAD.minSpeechMs;
        this.mode = 'waiting'; this.above = 0; this.speechMs = 0; this.silent = 0; this.captured = 0;
        return ok ? 'end' : 'discard';
      }
      return null;
    }
    // Bruit de fond : s'adapte lentement quand personne ne parle
    const barge = playback && bargeIn;
    const need = barge ? th.barge : th.start;
    if (rms < th.start && !playback) this.floor = Math.min(0.05, this.floor * 0.97 + rms * 0.03);
    if (this.mode === 'idle' && !barge) { this.above = 0; return null; }
    if (rms >= need) this.above += ms; else this.above = Math.max(0, this.above - ms * 2);
    if (this.above >= (barge ? VAD.bargeMs : VAD.startMs)) {
      this.mode = 'capturing'; this.speechMs = this.above; this.silent = 0; this.captured = this.above; this.above = 0;
      return barge ? 'barge' : 'start';
    }
    return null;
  }
}

export class HandsFreeMic {
  readonly detector = new SpeechDetector();
  bargeIn = true;
  /** L'interlocuteur est-il en train de parler ? (fourni par la salle d'entretien) */
  isPlayback: () => boolean = () => false;
  onStart?: (barge: boolean) => void;
  onUtterance?: (wav: Blob, speechMs: number) => void;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private preroll: Float32Array[] = [];
  private prerollLen = 0;
  private chunks: Float32Array[] = [];
  private startedAt = 0;
  private lastLevel = 0;

  static supported() {
    return typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);
  }

  async start() {
    if (this.ctx) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    this.src = this.ctx.createMediaStreamSource(this.stream);
    // Traitement par blocs de 2048 échantillons (≈ 43 ms) : léger, suffisant pour la détection
    this.node = this.ctx.createScriptProcessor(2048, 1, 1);
    const mute = this.ctx.createGain(); mute.gain.value = 0;
    this.src.connect(this.node); this.node.connect(mute); mute.connect(this.ctx.destination);
    const rate = this.ctx.sampleRate;
    const prerollMax = (VAD.prerollMs / 1000) * rate;
    this.node.onaudioprocess = (e) => {
      const x = new Float32Array(e.inputBuffer.getChannelData(0));
      let sum = 0; for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
      const rms = Math.sqrt(sum / x.length);
      this.lastLevel = rms;
      const ms = (x.length / rate) * 1000;
      const wasCapturing = this.detector.mode === 'capturing';
      if (wasCapturing) this.chunks.push(x);
      else { this.preroll.push(x); this.prerollLen += x.length; while (this.prerollLen - this.preroll[0].length > prerollMax) this.prerollLen -= this.preroll.shift()!.length; }
      const ev = this.detector.frame(rms, ms, this.isPlayback(), this.bargeIn);
      if (ev === 'start' || ev === 'barge') {
        this.chunks = [...this.preroll]; this.preroll = []; this.prerollLen = 0;
        this.startedAt = performance.now() - ms;
        this.onStart?.(ev === 'barge');
      } else if (ev === 'end') {
        const speechMs = Math.round(performance.now() - this.startedAt - this.detector.silenceMs);
        const wav = encodeWav(this.chunks, rate, 16000);
        this.chunks = [];
        this.detector.pause(); // la salle réarme l'écoute quand c'est de nouveau à l'étudiant
        this.onUtterance?.(wav, Math.max(0, speechMs));
      } else if (ev === 'discard') this.chunks = [];
    };
  }

  /** Attend la réponse de l'étudiant */
  listen() { this.detector.listen(); }
  /** Ne capture plus (l'interlocuteur réfléchit, transcription en cours…) ; la détection « couper la parole » reste active */
  pause() { this.detector.pause(); this.chunks = []; }
  get mode() { return this.detector.mode; }
  /** Niveau du micro 0..1 (indicateur visuel) */
  level() { return Math.min(1, this.lastLevel * 12); }

  stop() {
    try { this.node?.disconnect(); this.src?.disconnect(); } catch { /* déjà déconnecté */ }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.ctx = null; this.stream = null; this.node = null; this.src = null;
    this.chunks = []; this.preroll = []; this.prerollLen = 0; this.detector.pause();
  }
}

/** Assemble, rééchantillonne (interpolation linéaire) et encode en WAV PCM 16 bits mono. */
export function encodeWav(chunks: Float32Array[], inRate: number, outRate: number): Blob {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const input = new Float32Array(total);
  let o = 0; for (const c of chunks) { input.set(c, o); o += c.length; }
  const ratio = inRate / outRate;
  const n = Math.floor(total / ratio);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (off: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, outRate, true); v.setUint32(28, outRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const p = i * ratio, k = Math.floor(p), f = p - k;
    const s = (input[k] ?? 0) * (1 - f) + (input[k + 1] ?? input[k] ?? 0) * f;
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}
