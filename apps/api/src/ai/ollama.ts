import { config } from '../config.js';
import { unavailable } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/**
 * Client Ollama (auto-hébergé, gratuit). API : https://github.com/ollama/ollama/blob/main/docs/api.md
 * - chatStream : réponses de l'interlocuteur, jeton par jeton
 * - chatJson   : sorties structurées (évaluation, analyse) via `format` = schéma JSON
 * Une file limite le nombre de générations simultanées pour protéger la machine.
 */
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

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

function baseUrl() { return config.OLLAMA_URL.replace(/\/$/, ''); }

async function post(path: string, body: object, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    logger.warn({ err }, 'ollama unreachable');
    throw unavailable('ai_unavailable');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    logger.warn({ status: res.status, text: text.slice(0, 300) }, 'ollama error');
    if (res.status === 404) throw unavailable('ai_model_missing', { model: (body as { model: string }).model });
    throw unavailable('ai_error');
  }
  return res;
}

function withTimeout(outer?: AbortSignal) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), config.AI_TIMEOUT_MS);
  outer?.addEventListener('abort', () => ctrl.abort(), { once: true });
  return { signal: ctrl.signal, done: () => clearTimeout(t) };
}

export interface StreamResult { text: string; evalCount: number; promptCount: number; aborted: boolean }

export async function chatStream(
  messages: ChatMessage[], onToken: (t: string) => void,
  opts: { signal?: AbortSignal; temperature?: number; model?: string } = {},
): Promise<StreamResult> {
  await gate.acquire();
  const { signal, done } = withTimeout(opts.signal);
  let text = ''; let evalCount = 0; let promptCount = 0;
  try {
    const res = await post('/api/chat', {
      model: opts.model ?? config.OLLAMA_MODEL, messages, stream: true,
      options: { temperature: opts.temperature ?? 0.7, num_ctx: 8192 },
    }, signal);
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        const j = JSON.parse(line);
        if (j.error) throw unavailable('ai_error', j.error);
        const piece = j.message?.content ?? '';
        if (piece) { text += piece; onToken(piece); }
        if (j.done) { evalCount = j.eval_count ?? 0; promptCount = j.prompt_eval_count ?? 0; }
      }
    }
    return { text, evalCount, promptCount, aborted: false };
  } catch (err) {
    if ((err as Error).name === 'AbortError') return { text, evalCount, promptCount, aborted: true };
    throw err;
  } finally {
    done(); gate.release();
  }
}

export async function chatJson<T>(messages: ChatMessage[], schema: object, opts: { model?: string; temperature?: number } = {}): Promise<{ data: T; model: string; tokens: number }> {
  await gate.acquire();
  const { signal, done } = withTimeout();
  const model = opts.model ?? config.OLLAMA_EVAL_MODEL ?? config.OLLAMA_MODEL;
  try {
    const res = await post('/api/chat', {
      model, messages, stream: false, format: schema,
      options: { temperature: opts.temperature ?? 0.2, num_ctx: 12288 },
    }, signal);
    const j = await res.json();
    let data: T;
    try { data = JSON.parse(j.message?.content ?? ''); } catch { throw unavailable('ai_invalid_output'); }
    return { data, model, tokens: (j.eval_count ?? 0) + (j.prompt_eval_count ?? 0) };
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw unavailable('ai_timeout');
    throw err;
  } finally {
    done(); gate.release();
  }
}

/** État du service IA : joignable ? modèle installé ? */
export async function aiHealth() {
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(`${baseUrl()}/api/tags`, { signal: ctrl.signal }); clearTimeout(t);
    if (!r.ok) return { reachable: false, model: config.OLLAMA_MODEL, modelInstalled: false };
    const j = await r.json() as { models?: { name: string }[] };
    const names = (j.models ?? []).map((m) => m.name);
    const want = [config.OLLAMA_MODEL, config.OLLAMA_EVAL_MODEL].filter(Boolean) as string[];
    const has = (m: string) => names.some((n) => n === m || n === `${m}:latest`);
    return { reachable: true, model: config.OLLAMA_MODEL, modelInstalled: want.every(has), installed: names, queue: gate.stats };
  } catch {
    return { reachable: false, model: config.OLLAMA_MODEL, modelInstalled: false };
  }
}
