/**
 * Voix de l'interlocuteur, par ordre de préférence :
 * 1. Synthèse côté serveur (/api/voice/tts), si le serveur en héberge une.
 * 2. Piper exécuté dans le navigateur (WebAssembly), mêmes voix qu'en local, sans serveur.
 *    Le modèle est téléchargé une fois ; pendant ce temps, la voix du navigateur prend le relais.
 * 3. Synthèse vocale du navigateur (Web Speech API, voix fr-FR du système).
 * Les sorties 1 et 2 passent par Web Audio : un analyseur fournit le niveau sonore instantané
 * (synchronisation labiale de l'avatar). Les phrases sont mises en file au fil du streaming.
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
  localReady = false;
  localFailed = false;
  muted = false;
  onSpeakingChange?: (speaking: boolean) => void;
  /** Synthèse serveur attendue mais en échec */
  onFallback?: () => void;
  /** Téléchargement de la voix locale : progression (0..1), puis null quand c'est terminé ou abandonné */
  onLocalProgress?: (ratio: number | null) => void;
  private prefetch: { text: string; audio: Promise<ArrayBuffer> } | null = null;
  /** Préparation de la voix naturelle en cours : on l'attend (un peu) plutôt que de changer de voix en cours de réponse */
  private localPending: Promise<void> | null = null;
  /** Lecture en cours (file occupée), distincte de « son audible » qui pilote l'avatar */
  private busy = false;

  constructor(private gender: VoiceGender, private opts: { server?: boolean } = {}) {}

  static localSupported() {
    return typeof window !== 'undefined' && typeof WebAssembly === 'object' && typeof Worker !== 'undefined'
      && typeof navigator.storage?.getDirectory === 'function'
      // Écriture du cache de modèle depuis le fil de calcul (OPFS)
      && typeof (globalThis as { FileSystemFileHandle?: { prototype: object } }).FileSystemFileHandle?.prototype === 'object';
  }

  /** Prépare la voix Piper du navigateur (à appeler pour les modes vocal et avatar). */
  prepareNaturalVoice() {
    if (this.opts.server || this.localReady || this.localFailed || !Speaker.localSupported()) return;
    this.localPending = import('./piperClient')
      .then((m) => m.prepareVoice(this.gender, (r) => this.onLocalProgress?.(r)))
      .then(() => { this.localReady = true; this.onLocalProgress?.(null); })
      .catch(() => { this.localFailed = true; this.onLocalProgress?.(null); })
      .finally(() => { this.localPending = null; });
  }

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
    this.queue = []; this.pending = ''; this.prefetch = null; this.busy = false;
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
    if (this.busy || this.stopped) return;
    const text = this.queue.shift();
    if (!text) return;
    this.busy = true;
    const gen = this.generation;
    // Voix naturelle encore en préparation (modèle déjà téléchargé : quelques secondes) : on l'attend
    // jusqu'à 8 s pour ne pas commencer avec la voix du système puis en changer au milieu de la réponse.
    if (this.localPending && !this.opts.server) {
      await Promise.race([this.localPending, new Promise((r) => setTimeout(r, 8000))]);
      if (gen !== this.generation) { this.busy = false; return; }
    }
    const engine = this.opts.server && !this.serverFailed && this.ctx ? 'server'
      : this.localReady && !this.localFailed && this.ctx ? 'local' : 'browser';
    try {
      if (engine === 'browser') await this.playBrowser(text, gen);
      else await this.playAudio(await this.audioFor(text, engine), gen);
    } catch {
      if (engine === 'server' && !this.serverFailed) { this.serverFailed = true; this.onFallback?.(); }
      if (engine === 'local') this.localFailed = true;
      if (gen === this.generation) await this.playBrowser(text, gen).catch(() => {});
    }
    this.source = null;
    this.busy = false;
    if (gen !== this.generation) return;
    if (this.queue.length) this.pump();
    // Petite pause entre deux phrases : l'avatar ne « décroche » pas si la suivante arrive aussitôt
    else setTimeout(() => { if (!this.busy && !this.queue.length) this.setPlaying(false); }, 250);
  }

  /** Audio d'une phrase ; la phrase suivante est synthétisée pendant la lecture de celle-ci. */
  private audioFor(text: string, engine: 'server' | 'local'): Promise<ArrayBuffer> {
    const audio = this.prefetch?.text === text ? this.prefetch.audio : this.synth(text, engine);
    this.prefetch = null;
    const next = this.queue[0];
    if (next) { this.prefetch = { text: next, audio: this.synth(next, engine) }; this.prefetch.audio.catch(() => {}); }
    return audio;
  }

  private async synth(text: string, engine: 'server' | 'local'): Promise<ArrayBuffer> {
    if (engine === 'local') {
      // Calcul dans un fil séparé : l'animation de l'avatar n'est jamais bloquée
      const m = await import('./piperClient');
      return m.speakToWav(this.gender, text);
    }
    const res = await fetch('/api/voice/tts', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-fosyco-csrf': '1' }, body: JSON.stringify({ text, voice: this.gender }) });
    if (!res.ok) throw new Error('tts');
    return res.arrayBuffer();
  }

  private async playAudio(data: ArrayBuffer, gen: number) {
    const audio = await this.ctx!.decodeAudioData(data);
    if (gen !== this.generation) return;
    await new Promise<void>((resolve) => {
      const src = this.ctx!.createBufferSource();
      src.buffer = audio; src.connect(this.analyser!);
      src.onended = () => resolve();
      this.source = src; src.start();
      this.setPlaying(true); // l'avatar parle quand le son démarre, pas pendant le calcul
    });
  }

  private playBrowser(text: string, gen: number) {
    return new Promise<void>((resolve, reject) => {
      if (!('speechSynthesis' in window)) return reject(new Error('no_tts'));
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'fr-FR'; u.rate = 1;
      const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('fr'));
      if (voices.length) u.voice = voices.find((v) => /female|femme|amelie|audrey|marie|julie/i.test(v.name) === (this.gender === 'female')) ?? voices[0];
      // Pas d'accès au signal audio de la voix du système : la bouche s'ouvre à chaque mot prononcé
      // (événements « boundary »). Sans ces événements (voix en ligne), rythme syllabique approximatif.
      let lastWord = 0, sawBoundary = false;
      let iv: ReturnType<typeof setInterval> | null = null;
      const end = () => { if (iv) clearInterval(iv); iv = null; this.fallbackLevel = 0; resolve(); };
      u.onstart = () => {
        this.setPlaying(true);
        iv = setInterval(() => {
          const since = performance.now() - lastWord;
          this.fallbackLevel = sawBoundary ? Math.max(0, 0.75 - since / 260) : 0.2 + Math.random() * 0.45;
        }, 40);
      };
      u.onboundary = (e) => { if (e.name === 'word') { sawBoundary = true; lastWord = performance.now(); } };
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
