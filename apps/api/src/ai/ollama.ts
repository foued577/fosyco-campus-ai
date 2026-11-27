import { config } from '../config.js';
import { unavailable } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { AiProvider, ChatMessage } from './types.js';

/** Fournisseur Ollama (local ou serveur privé). API : https://github.com/ollama/ollama/blob/main/docs/api.md */
const base = () => config.OLLAMA_URL.replace(/\/$/, '');
const headers = () => ({ 'content-type': 'application/json', ...(config.OLLAMA_AUTH_HEADER ? { authorization: config.OLLAMA_AUTH_HEADER } : {}) });

async function post(path: string, body: object, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, { method: 'POST', headers: headers(), body: JSON.stringify(body), signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    logger.warn({ err: (err as Error).message }, 'ollama unreachable');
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

export const ollamaProvider: AiProvider = {
  name: 'ollama',
  async stream(messages: ChatMessage[], onToken, opts) {
    let text = ''; let evalCount = 0; let promptCount = 0;
    const res = await post('/api/chat', {
      model: opts.model ?? config.OLLAMA_MODEL, messages, stream: true,
      options: { temperature: opts.temperature ?? 0.7, num_ctx: 8192 },
    }, opts.signal);
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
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
  },
  async json(messages, schema, opts) {
    const model = opts.model ?? config.OLLAMA_EVAL_MODEL ?? config.OLLAMA_MODEL;
    const res = await post('/api/chat', { model, messages, stream: false, format: schema, options: { temperature: opts.temperature ?? 0.2, num_ctx: 12288 } }, opts.signal);
    const j = await res.json();
    return { raw: j.message?.content ?? '', model, tokens: (j.eval_count ?? 0) + (j.prompt_eval_count ?? 0) };
  },
  async health() {
    const model = config.OLLAMA_MODEL;
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
      const r = await fetch(`${base()}/api/tags`, { signal: ctrl.signal, headers: headers() }); clearTimeout(t);
      if (!r.ok) return { provider: 'ollama', reachable: false, model, modelInstalled: false };
      const j = await r.json() as { models?: { name: string }[] };
      const names = (j.models ?? []).map((m) => m.name);
      const want = [config.OLLAMA_MODEL, config.OLLAMA_EVAL_MODEL].filter(Boolean) as string[];
      const has = (m: string) => names.some((n) => n === m || n === `${m}:latest`);
      return { provider: 'ollama', reachable: true, model, modelInstalled: want.every(has), installed: names };
    } catch {
      return { provider: 'ollama', reachable: false, model, modelInstalled: false };
    }
  },
};
