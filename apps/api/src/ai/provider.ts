import { config } from '../config.js';
import { unavailable } from '../lib/errors.js';
import { ollamaProvider } from './ollama.js';
import { openaiProvider } from './openai.js';
import type { AiProvider, ChatMessage, StreamResult } from './types.js';
export type { ChatMessage, StreamResult } from './types.js';

/**
 * Point d'entrée unique de l'IA. Le fournisseur est choisi par AI_PROVIDER.
 * Une file limite les générations simultanées pour protéger le serveur IA.
 */
const noneProvider: AiProvider = {
  name: 'none',
  stream: async () => { throw unavailable('ai_unavailable'); },
  json: async () => { throw unavailable('ai_unavailable'); },
  health: async () => ({ provider: 'none', reachable: false, model: '', modelInstalled: false }),
};
const providers: Record<string, AiProvider> = { ollama: ollamaProvider, openai: openaiProvider, none: noneProvider };
export const ai = () => providers[config.AI_PROVIDER];

class Semaphore {
  private active = 0;
  private queue: (() => void)[] = [];
  constructor(private max: number, private maxQueue: number) {}
  async acquire() {
    if (this.active < this.max) { this.active++; return; }
    if (this.queue.length >= this.maxQueue) throw unavailable('ai_busy');
    await new Promise<void>((r) => this.queue.push(r));
    this.active++;
  }
  release() { this.active--; this.queue.shift()?.(); }
  get stats() { return { active: this.active, queued: this.queue.length }; }
}
const gate = new Semaphore(config.AI_MAX_CONCURRENCY, 50);
export const aiQueueStats = () => gate.stats;

function withTimeout(outer?: AbortSignal) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), config.AI_TIMEOUT_MS);
  outer?.addEventListener('abort', () => ctrl.abort(), { once: true });
  return { signal: ctrl.signal, done: () => clearTimeout(t) };
}

export async function chatStream(messages: ChatMessage[], onToken: (t: string) => void, opts: { signal?: AbortSignal; temperature?: number; model?: string } = {}): Promise<StreamResult> {
  if (config.AI_PROVIDER === 'none') throw unavailable('ai_unavailable');
  await gate.acquire();
  const { signal, done } = withTimeout(opts.signal);
  let partial = '';
  try {
    return await ai().stream(messages, (t) => { partial += t; onToken(t); }, { ...opts, signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') return { text: partial, evalCount: 0, promptCount: 0, aborted: true };
    throw err;
  } finally { done(); gate.release(); }
}

export async function chatJson<T>(messages: ChatMessage[], schema: object, opts: { model?: string; temperature?: number } = {}): Promise<{ data: T; model: string; tokens: number }> {
  if (config.AI_PROVIDER === 'none') throw unavailable('ai_unavailable');
  await gate.acquire();
  const { signal, done } = withTimeout();
  try {
    const r = await ai().json(messages, schema, { ...opts, signal });
    let data: T;
    try { data = JSON.parse(r.raw); } catch { throw unavailable('ai_invalid_output'); }
    return { data, model: r.model, tokens: r.tokens };
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw unavailable('ai_timeout');
    throw err;
  } finally { done(); gate.release(); }
}

export async function aiHealth() {
  const h = await ai().health();
  return { ...h, queue: gate.stats };
}
