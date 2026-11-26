/**
 * Voix de l'interlocuteur.
 * - Principal : synthèse Piper côté serveur (/api/voice/tts), lue via Web Audio. Un analyseur
 *   fournit le niveau sonore instantané (utilisé pour la synchronisation labiale de l'avatar).
 * - Repli : synthèse vocale du navigateur (Web Speech API, voix fr-FR locale), si Piper est indisponible.
 * Les phrases sont mises en file au fil du streaming : la voix démarre dès la première phrase.
 */
export type VoiceGender = 'female' | 'male';

export class Speaker {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private queue: string[] = [];
  private pending = '';
  private playing = false;
  private stopped = false;
  private generation = 0;
  private fallbackLevel = 0;
  private buf = new Uint8Array(256);
  serverFailed = false;
  muted = false;
  onSpeakingChange?: (speaking: boolean) => void;
  onFallback?: () => void;

  constructor(private gender: VoiceGender) {}

  /** À appeler depuis un geste utilisateur (politique d'autoplay des navigateurs) */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** Ajoute du texte en flux ; les phrases complètes sont mises en file. */
  feed(chunk: string) {
    if (this.muted) return;
    this.stopped = false;
    this.pending += chunk;
    const re = /[^.!?…]+[.!?…]+["»)\s]*/g;
    let m: RegExpExecArray | null; let consumed = 0;
    while ((m = re.exec(this.pending))) { const s = m[0].trim(); if (s.length > 1) this.queue.push(s); consumed = re.lastIndex; }
    this.pending = this.pending.slice(consumed);
    this.pump();
  }
  /** Fin du flux : énonce le reste */
  flush() { const r = this.pending.trim(); this.pending = ''; if (r && !this.muted) { this.queue.push(r); this.pump(); } }

  stop() {
    this.stopped = true; this.generation++;
    this.queue = []; this.pending = '';
    try { this.source?.stop(); } catch { /* déjà arrêté */ }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    this.setPlaying(false);
  }

  /** Niveau sonore 0..1 (pour l'animation de la bouche) */
  level(): number {
    if (this.analyser && this.source) {
      this.analyser.getByteTimeDomainData(this.buf);
      let sum = 0; for (const v of this.buf) { const d = (v - 128) / 128; sum += d * d; }
      return Math.min(1, Math.sqrt(sum / this.buf.length) * 4.5);
    }
    return this.fallbackLevel;
  }
  get speaking() { return this.playing; }

  private setPlaying(v: boolean) { if (this.playing !== v) { this.playing = v; this.onSpeakingChange?.(v); } }

  private async pump() {
    if (this.playing || this.stopped) return;
    const text = this.queue.shift();
    if (!text) return;
    this.setPlaying(true);
    const gen = this.generation;
    try {
      if (!this.serverFailed && this.ctx) await this.playServer(text, gen);
      else await this.playBrowser(text, gen);
    } catch {
      if (!this.serverFailed) { this.serverFailed = true; this.onFallback?.(); }
      if (gen === this.generation) await this.playBrowser(text, gen).catch(() => {});
    }
    this.source = null;
    if (gen !== this.generation) return;
    this.setPlaying(false);
    if (this.queue.length) this.pump();
  }

  private async playServer(text: string, gen: number) {
    const res = await fetch('/api/voice/tts', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-fosyco-csrf': '1' }, body: JSON.stringify({ text, voice: this.gender }) });
    if (!res.ok) throw new Error('tts');
    const audio = await this.ctx!.decodeAudioData(await res.arrayBuffer());
    if (gen !== this.generation) return;
    await new Promise<void>((resolve) => {
      const src = this.ctx!.createBufferSource();
      src.buffer = audio; src.connect(this.analyser!);
      src.onended = () => resolve();
      this.source = src; src.start();
    });
  }

  private playBrowser(text: string, gen: number) {
    return new Promise<void>((resolve, reject) => {
      if (!('speechSynthesis' in window)) return reject(new Error('no_tts'));
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'fr-FR'; u.rate = 1;
      const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('fr'));
      if (voices.length) u.voice = voices.find((v) => /female|femme|amelie|audrey|marie|julie/i.test(v.name) === (this.gender === 'female')) ?? voices[0];
      // Repli : pas d'accès au signal audio, on anime la bouche au rythme des mots
      let iv: ReturnType<typeof setInterval> | null = setInterval(() => { this.fallbackLevel = 0.25 + Math.random() * 0.55; }, 90);
      const end = () => { if (iv) clearInterval(iv); iv = null; this.fallbackLevel = 0; resolve(); };
      u.onend = end; u.onerror = end;
      if (gen !== this.generation) return end();
      window.speechSynthesis.speak(u);
    });
  }
}

/** Enregistrement micro : renvoie un Blob audio compressé (webm/ogg/mp4 selon le navigateur) */
export class Recorder {
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private stream: MediaStream | null = null;
  static supported() { return typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia; }
  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    this.rec = new MediaRecorder(this.stream, type ? { mimeType: type } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
  }
  stop(): Promise<Blob> {
    return new Promise((resolve) => {
      if (!this.rec) return resolve(new Blob());
      this.rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: this.rec!.mimeType || 'audio/webm' });
        this.stream?.getTracks().forEach((t) => t.stop());
        this.rec = null; resolve(blob);
      };
      this.rec.stop();
    });
  }
  cancel() { try { this.rec?.stop(); } catch { /* ignore */ } this.stream?.getTracks().forEach((t) => t.stop()); this.rec = null; }
}
