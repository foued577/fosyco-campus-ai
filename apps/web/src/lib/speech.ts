/**
 * Voix de l'interlocuteur, par ordre de préférence :
 * 1. Synthèse côté serveur (/api/voice/tts), si le serveur en héberge une.
 * 2. Piper exécuté dans le navigateur (WebAssembly), mêmes voix qu'en local, sans serveur.
 *    Le modèle est téléchargé une fois ; pendant ce temps, la voix du navigateur prend le relais.
 * 3. Synthèse vocale du navigateur (Web Speech API, voix fr-FR du système).
 * Les sorties 1 et 2 passent par Web Audio : un analyseur fournit le niveau sonore instantané
 * (synchronisation labiale de l'avatar). Les phrases sont mises en file au fil du streaming.
 */
import { visemeTrack } from './visemes';

export type VoiceGender = 'female' | 'male';

/**
 * Découpage du texte reçu en flux en segments à prononcer. Renvoie la position (exclue) de la fin du
 * prochain segment prêt, ou -1 s'il faut attendre la suite.
 * - Fin de phrase : ponctuation forte suivie d'un espace (« 3.5 » ou « … » en cours de flux ne coupent pas).
 * - eager (voix inactive) : on démarre dès la première proposition (virgule, point-virgule, deux-points)
 *   pour que l'avatar parle vite ; ensuite on privilégie des phrases entières (meilleure intonation).
 * - Phrase très longue : coupée à une proposition pour ne pas retarder la synthèse.
 */
export function nextCut(s: string, final: boolean, eager: boolean): number {
  const sentence = /[.!?…]+["»)]*(?=\s)/g;
  let end = -1;
  for (let m; (m = sentence.exec(s));) { const e = m.index + m[0].length; if (/\p{L}/u.test(s.slice(0, e))) { end = e; break; } }
  const clause = (min: number, max: number, last: boolean) => {
    const re = /[,;:]["»)]*(?=\s)/g; let found = -1;
    for (let m; (m = re.exec(s));) { const e = m.index + m[0].length; if (e > max) break; if (e >= min) { found = e; if (!last) break; } }
    return found;
  };
  if (end !== -1) {
    if (eager && end > 90) { const c = clause(18, end, false); if (c !== -1) return c; }
    if (end > 200) { const c = clause(60, end, true); if (c !== -1) return c; }
    return end;
  }
  if (eager) { const c = clause(18, s.length, false); if (c !== -1) return c; }
  if (s.length >= 160) { const c = clause(60, s.length, true); if (c !== -1) return c; }
  return final && /\p{L}/u.test(s) ? s.length : -1;
}

type Item = { text: string; end: number; audio?: Promise<ArrayBuffer> };
/** Enveloppe sonore : 100 valeurs par seconde */
const ENV_RATE = 100;
/** Avance de la bouche sur le son (compense le lissage de l'animation) */
const LIP_LEAD = 0.05;

export class Speaker {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private items: Item[] = [];
  private pending = '';
  /** Position, dans la réplique en cours, du début de `pending` */
  private base = 0;
  private playing = false;
  private stopped = false;
  private generation = 0;
  private fallbackLevel = 0;
  /** Enveloppe de la phrase en cours de lecture et instant (horloge audio) de son début */
  private env: { data: Float32Array; t0: number; vis: Int8Array; question: boolean } | null = null;
  /** Phrase lue par la voix du système (pas d'accès au son) : question ou non, pour l'expression */
  private browserQuestion = false;
  serverFailed = false;
  localReady = false;
  localFailed = false;
  /** Modèle en cours de téléchargement (première utilisation) : on n'attend pas la voix naturelle */
  private localDownloading = false;
  muted = false;
  onSpeakingChange?: (speaking: boolean) => void;
  /** Voix occupée (phrases en attente ou en lecture) : l'avatar « s'apprête à parler » */
  onActiveChange?: (active: boolean) => void;
  /** Texte de la réplique prononcé jusqu'ici (position de fin), pour afficher le texte au rythme de la voix */
  onReveal?: (end: number) => void;
  /** Synthèse serveur attendue mais en échec */
  onFallback?: () => void;
  /** Téléchargement de la voix locale : progression (0..1), puis null quand c'est terminé ou abandonné */
  onLocalProgress?: (ratio: number | null) => void;
  /** Préparation de la voix naturelle en cours */
  private localPending: Promise<void> | null = null;
  /** Lecture en cours (file occupée) */
  private busy = false;
  private activeFlag = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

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
      .then((m) => m.prepareVoice(this.gender, (r) => { if (r < 1) this.localDownloading = true; this.onLocalProgress?.(r); }))
      .then(() => { this.localReady = true; this.onLocalProgress?.(null); })
      .catch(() => { this.localFailed = true; this.onLocalProgress?.(null); })
      .finally(() => { this.localPending = null; this.localDownloading = false; });
  }

  /** À appeler depuis un geste utilisateur (politique d'autoplay des navigateurs) */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  /** Nouvelle réplique : interrompt la précédente et remet le compteur de texte à zéro. */
  beginReply() { this.stop(); this.stopped = false; }

  get active() { return this.activeFlag; }

  /** Ajoute du texte en flux ; les segments prêts sont mis en file (et synthétisés aussitôt). */
  feed(chunk: string) {
    if (this.muted) return;
    this.stopped = false;
    this.pending += chunk;
    this.cut(false);
  }
  /** Fin du flux : énonce le reste */
  flush() { if (!this.muted) this.cut(true); }

  private cut(final: boolean) {
    for (;;) {
      const eager = !this.busy && this.items.length === 0;
      const at = nextCut(this.pending, final, eager);
      if (at < 0) break;
      const text = this.pending.slice(0, at).trim();
      this.pending = this.pending.slice(at); this.base += at;
      if (/\p{L}/u.test(text)) this.enqueue({ text, end: this.base });
    }
  }

  private enqueue(item: Item) {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    this.setActive(true);
    // Synthèse lancée dès que la phrase est connue : elle est prête quand vient son tour
    const engine = this.engine();
    if (engine !== 'browser' && !this.localPending) item.audio = this.synth(item.text, engine);
    this.items.push(item);
    this.pump();
  }

  stop() {
    this.stopped = true; this.generation++;
    this.items = []; this.pending = ''; this.base = 0; this.busy = false; this.env = null;
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    try { this.source?.stop(); } catch { /* déjà arrêté */ }
    this.source = null;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    this.setPlaying(false);
    this.setActive(false);
  }

  /** Niveau sonore 0..1 (pour l'animation de la bouche), aligné sur ce qui sort réellement des haut-parleurs */
  level(): number {
    if (this.env && this.ctx) {
      const latency = this.ctx.outputLatency || this.ctx.baseLatency || 0;
      const i = Math.floor((this.ctx.currentTime - this.env.t0 - latency + LIP_LEAD) * ENV_RATE);
      return i >= 0 && i < this.env.data.length ? this.env.data[i] : 0;
    }
    return this.fallbackLevel;
  }
  get speaking() { return this.playing; }

  private frameIndex() {
    if (!this.env || !this.ctx) return -1;
    const latency = this.ctx.outputLatency || this.ctx.baseLatency || 0;
    return Math.floor((this.ctx.currentTime - this.env.t0 - latency + LIP_LEAD) * ENV_RATE);
  }
  /** Visème en cours (indice dans VISEMES), -1 : bouche au repos, -2 : inconnu (voix du système) */
  viseme(): number {
    if (!this.env) return -2;
    const i = this.frameIndex();
    return i >= 0 && i < this.env.vis.length ? this.env.vis[i] : -1;
  }
  /** La phrase en cours est-elle une question ? (sourcils levés, tête légèrement inclinée) */
  get question() { return this.env ? this.env.question : this.playing && this.browserQuestion; }

  private setPlaying(v: boolean) { if (this.playing !== v) { this.playing = v; this.onSpeakingChange?.(v); } }
  private setActive(v: boolean) { if (this.activeFlag !== v) { this.activeFlag = v; this.onActiveChange?.(v); } }

  private engine(): 'server' | 'local' | 'browser' {
    return this.opts.server && !this.serverFailed && this.ctx ? 'server'
      : this.localReady && !this.localFailed && this.ctx ? 'local' : 'browser';
  }

  private async pump() {
    if (this.busy || this.stopped) return;
    const item = this.items.shift();
    if (!item) return;
    this.busy = true;
    const gen = this.generation;
    // Voix naturelle en cours d'initialisation (modèle déjà en cache : 1 à 2 s) : on l'attend un peu
    // plutôt que de commencer avec la voix du système. Pendant un premier téléchargement, on n'attend pas.
    if (this.localPending && !this.opts.server && !this.localDownloading) {
      await Promise.race([this.localPending, new Promise((r) => setTimeout(r, 4000))]);
      if (gen !== this.generation) return;
    }
    const engine = this.engine();
    try {
      if (engine === 'browser') await this.playBrowser(item, gen);
      else {
        const audio = item.audio ?? this.synth(item.text, engine);
        // Phrases arrivées avant que la voix soit prête : synthèse lancée maintenant, dans l'ordre
        for (const i of this.items) i.audio ??= this.synth(i.text, engine);
        await this.playAudio(await audio, item, gen);
      }
    } catch {
      if (gen !== this.generation) return;
      if (engine === 'server' && !this.serverFailed) { this.serverFailed = true; this.onFallback?.(); }
      if (engine === 'local') { this.localFailed = true; console.warn('[FoSyCo] voix naturelle indisponible : voix du système utilisée'); }
      for (const i of this.items) i.audio = undefined;
      await this.playBrowser(item, gen).catch(() => {});
    }
    if (gen !== this.generation) return;
    this.source = null; this.env = null;
    this.busy = false;
    if (this.items.length) { this.pump(); return; }
    // Petite pause : l'avatar ne « décroche » pas si la phrase suivante arrive aussitôt
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (!this.busy && !this.items.length) { this.setPlaying(false); this.setActive(false); }
    }, 300);
  }

  private synth(text: string, engine: 'server' | 'local'): Promise<ArrayBuffer> {
    const p = (async () => {
      if (engine === 'local') {
        // Calcul dans un fil séparé : l'animation de l'avatar n'est jamais bloquée
        const m = await import('./piperClient');
        return m.speakToWav(this.gender, text);
      }
      const res = await fetch('/api/voice/tts', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-fosyco-csrf': '1' }, body: JSON.stringify({ text, voice: this.gender }) });
      if (!res.ok) throw new Error('tts');
      return res.arrayBuffer();
    })();
    p.catch(() => {}); // erreur traitée au moment de la lecture
    return p;
  }

  /** Lit une phrase ; le texte correspondant s'affiche et la bouche bouge quand le son sort réellement. */
  private async playAudio(data: ArrayBuffer, item: Item, gen: number) {
    const ctx = this.ctx!;
    const audio = await ctx.decodeAudioData(data);
    if (gen !== this.generation) return;
    const env = envelope(audio);
    const vis = visemeTrack(item.text, env);
    const question = /\?\s*["»)]*$/.test(item.text);
    await new Promise<void>((resolve) => {
      const src = ctx.createBufferSource();
      src.buffer = audio; src.connect(this.analyser!);
      src.onended = () => resolve();
      const t0 = ctx.currentTime + 0.02;
      this.source = src; this.env = { data: env, t0, vis, question };
      src.start(t0);
      const latency = ctx.outputLatency || ctx.baseLatency || 0;
      setTimeout(() => {
        if (gen !== this.generation) return;
        this.setPlaying(true);
        this.onReveal?.(item.end);
      }, (0.02 + latency) * 1000);
    });
  }

  private playBrowser(item: Item, gen: number) {
    return new Promise<void>((resolve, reject) => {
      if (!('speechSynthesis' in window)) return reject(new Error('no_tts'));
      const u = new SpeechSynthesisUtterance(item.text);
      this.browserQuestion = /\?\s*["»)]*$/.test(item.text);
      u.lang = 'fr-FR'; u.rate = 1;
      const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith('fr'));
      if (voices.length) u.voice = voices.find((v) => /female|femme|amelie|audrey|marie|julie|denise|hortense/i.test(v.name) === (this.gender === 'female')) ?? voices[0];
      // Pas d'accès au signal audio de la voix du système : la bouche s'ouvre à chaque mot prononcé
      // (événements « boundary »). Sans ces événements (voix en ligne), rythme syllabique approximatif.
      let lastWord = 0, sawBoundary = false;
      let iv: ReturnType<typeof setInterval> | null = null;
      const end = () => { if (iv) clearInterval(iv); iv = null; this.fallbackLevel = 0; resolve(); };
      u.onstart = () => {
        if (gen !== this.generation) return;
        this.setPlaying(true);
        this.onReveal?.(item.end);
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

/** Enveloppe RMS (0..1) d'un son, ENV_RATE valeurs par seconde */
export function envelope(audio: { sampleRate: number; length: number; getChannelData(c: number): Float32Array }): Float32Array {
  const x = audio.getChannelData(0);
  const step = Math.max(1, Math.round(audio.sampleRate / ENV_RATE));
  const out = new Float32Array(Math.ceil(audio.length / step));
  for (let k = 0; k < out.length; k++) {
    let sum = 0; const a = k * step, b = Math.min(x.length, a + step);
    for (let i = a; i < b; i++) sum += x[i] * x[i];
    out[k] = Math.min(1, Math.sqrt(sum / Math.max(1, b - a)) * 4.5);
  }
  return out;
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
