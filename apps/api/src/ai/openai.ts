import { config } from '../config.js';
import { unavailable } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { AiProvider } from './types.js';
import { extractJson, internalAuthHeaders } from './internal.js';

/**
 * Fournisseur compatible OpenAI (/v1/chat/completions) : serveur IA distant auto-hébergé
 * (vLLM, llama.cpp server, LM Studio, Ollama /v1) ou API externe. La clé reste côté serveur.
 */
const url = (p: string) => `${config.OPENAI_BASE_URL}${p}`;
const headers = () => ({
  'content-type': 'application/json',
  ...internalAuthHeaders(config.OPENAI_BASE_URL),
  ...(config.OPENAI_API_KEY ? { authorization: `Bearer ${config.OPENAI_API_KEY}` } : {}),
});

async function post(body: object, signal: AbortSignal) {
  let res: Response;
  try {
    res = await fetch(url('/chat/completions'), { method: 'POST', headers: headers(), body: JSON.stringify(body), signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    logger.warn({ err: (err as Error).message }, 'openai-compatible unreachable');
    throw unavailable('ai_unavailable');
  }
  if (!res.ok) {
    const text = (await res.text().catch(() => '')).slice(0, 300);
    logger.warn({ status: res.status, text }, 'openai-compatible error');
    if (res.status === 404) throw unavailable('ai_model_missing', { model: config.OPENAI_MODEL });
    if (res.status === 429) throw unavailable(text.includes('daily_quota') ? 'ai_quota' : 'ai_busy');
    throw unavailable('ai_error');
  }
  return res;
}

export const openaiProvider: AiProvider = {
  name: 'openai',
  async stream(messages, onToken, opts) {
    const res = await post({ model: opts.model ?? config.OPENAI_MODEL, messages, stream: true, temperature: opts.temperature ?? 0.7, stream_options: { include_usage: true } }, opts.signal);
    const reader = res.body!.getReader(); const dec = new TextDecoder();
    let buf = ''; let text = ''; let evalCount = 0; let promptCount = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        const j = JSON.parse(data);
        const piece = j.choices?.[0]?.delta?.content ?? '';
        if (piece) { text += piece; onToken(piece); }
        if (j.usage) { evalCount = j.usage.completion_tokens ?? 0; promptCount = j.usage.prompt_tokens ?? 0; }
      }
    }
    return { text, evalCount, promptCount, aborted: false };
  },
  async json(messages, schema, opts) {
    const model = opts.model ?? config.OPENAI_MODEL;
    const res = await post({
      model, messages, stream: false, temperature: opts.temperature ?? 0.2,
      response_format: { type: 'json_schema', json_schema: { name: 'result', schema } },
    }, opts.signal);
    const j = await res.json();
    const content: string = j.choices?.[0]?.message?.content ?? '';
    return { raw: extractJson(content) ?? content, model, tokens: j.usage?.total_tokens ?? 0 };
  },
  async health() {
    const model = config.OPENAI_MODEL;
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(url('/models'), { headers: headers(), signal: ctrl.signal }); clearTimeout(t);
      if (!r.ok) return { provider: 'openai', reachable: false, model, modelInstalled: false };
      const j = await r.json() as { data?: { id: string }[] };
      const ids = (j.data ?? []).map((m) => m.id);
      return { provider: 'openai', reachable: true, model, modelInstalled: ids.length === 0 || ids.includes(model), installed: ids };
    } catch {
      return { provider: 'openai', reachable: false, model, modelInstalled: false };
    }
  },
};
