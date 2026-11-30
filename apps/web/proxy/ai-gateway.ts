/**
 * Passerelle IA interne : Cloudflare Workers AI (offre gratuite, liaison « AI » du projet Pages).
 *
 * Appelée uniquement par l'API (Render), authentifiée par PROXY_SHARED_SECRET. Elle imite les
 * interfaces déjà prises en charge par l'API, qui n'a donc besoin que d'URL :
 *   POST {base}/v1/chat/completions    compatible OpenAI (flux SSE ou réponse unique, JSON contraint)
 *   GET  {base}/v1/models
 *   POST {base}/whisper/inference      compatible whisper.cpp (multipart « file », « language ») → { text }
 *   POST {base}/piper/synthesize       compatible serveur Piper ({ text, voice }) → audio/mpeg
 *   GET  {base}/whisper/ , {base}/piper/voices   sondes de santé
 *
 * Offre gratuite Workers AI : 10 000 neurones/jour, puis erreur (aucune facturation possible sans
 * offre payante). Le dépassement est renvoyé en 429 { error: 'daily_quota' }.
 */

export interface AiBinding { run(model: string, input: Record<string, unknown>): Promise<unknown> }
export interface GatewayEnv { AI?: AiBinding; PROXY_SHARED_SECRET?: string }

export const STT_MODEL = '@cf/openai/whisper-large-v3-turbo';
/** Retiré par Cloudflare le 20/11/2026 (erreur 5028) : la synthèse via la passerelle n'est plus utilisée. */
export const TTS_MODEL = '@cf/myshell-ai/melotts';
/**
 * Modèles de texte autorisés : on évite qu'une mauvaise configuration épuise le quota du jour.
 * Catalogue vérifié le 30/11/2026 (24 modèles retirés par Cloudflare le 20/11/2026, dont MeloTTS).
 */
export const CHAT_MODELS = new Set([
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
  '@cf/openai/gpt-oss-20b',
  '@cf/zai-org/glm-4.7-flash',
  '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
]);
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function isAuthorized(request: Request, env: GatewayEnv) {
  const secret = env.PROXY_SHARED_SECRET ?? '';
  if (secret.length < 16) return false;
  const given = request.headers.get('x-fosyco-proxy-secret')
    ?? (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  return safeEqual(given, secret);
}

/** Erreur Workers AI → réponse HTTP (quota du jour, entrée refusée, indisponibilité). */
export function mapAiError(err: unknown): Response {
  const msg = String((err as Error)?.message ?? err);
  if (/3036|neuron|daily|quota|limit/i.test(msg)) return json(429, { error: 'daily_quota' }, { 'retry-after': '3600' });
  if (/3010|3007|invalid|input/i.test(msg)) return json(400, { error: 'invalid_input', detail: msg.slice(0, 200) });
  return json(502, { error: 'upstream_error', detail: msg.slice(0, 200) });
}

export function toBase64(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromBase64(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Extrait l'objet JSON d'une réponse de modèle (balises de réflexion, blocs ```json, texte autour). */
export function extractJson(text: string): string | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
  try { JSON.parse(cleaned); return cleaned; } catch { /* on cherche l'objet */ }
  const start = cleaned.indexOf('{'); const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const candidate = cleaned.slice(start, end + 1);
  try { JSON.parse(candidate); return candidate; } catch { return null; }
}

interface ChatBody {
  model?: string; messages?: { role: string; content: string }[]; stream?: boolean;
  temperature?: number; max_tokens?: number;
  response_format?: { type?: string; json_schema?: { schema?: object } };
}

/** Texte et usage d'un résultat Workers AI, quel que soit son format (natif ou compatible OpenAI). */
type Usage = { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
function readResult(r: unknown): { text: string; usage?: Usage; finish?: string } {
  const o = (r ?? {}) as Record<string, any>;
  if (typeof o.response === 'string') return { text: o.response, usage: o.usage };
  if (o.response && typeof o.response === 'object') return { text: JSON.stringify(o.response), usage: o.usage };
  const choice = o.choices?.[0];
  const c = choice?.message?.content;
  return { text: typeof c === 'string' ? c : '', usage: o.usage, finish: choice?.finish_reason };
}
/** Forme d'un résultat inattendu, pour le diagnostic (sans son contenu). */
const shapeOf = (r: unknown) => r === null ? 'null' : r instanceof ReadableStream ? 'stream' : typeof r === 'object' ? `{${Object.keys(r as object).slice(0, 8).join(',')}}` : typeof r;

async function chat(request: Request, env: GatewayEnv): Promise<Response> {
  let b: ChatBody;
  try { b = await request.json() as ChatBody; } catch { return json(400, { error: 'invalid_json' }); }
  const model = b.model ?? '';
  if (!CHAT_MODELS.has(model)) return json(404, { error: 'model_not_allowed', model });
  if (!Array.isArray(b.messages) || b.messages.length === 0) return json(400, { error: 'messages_required' });
  const wantsJson = b.response_format?.type === 'json_schema';
  const messages = b.messages.map((m) => ({ role: m.role, content: String(m.content ?? '') }));
  if (wantsJson) {
    const schema = JSON.stringify(b.response_format?.json_schema?.schema ?? {});
    messages.unshift({ role: 'system', content: `Réponds uniquement avec un objet JSON valide, sans texte autour ni bloc de code, conforme à ce schéma JSON : ${schema}` });
  }
  const maxTokens = Math.min(b.max_tokens ?? (wantsJson ? 8192 : 1024), 8192);
  const input: Record<string, unknown> = {
    messages, temperature: b.temperature ?? 0.7, max_tokens: maxTokens, max_completion_tokens: maxTokens,
    // Entretien et évaluation n'ont pas besoin du mode « réflexion » : il ralentit chaque réponse
    // et consomme le quota gratuit sans rien montrer à l'étudiant.
    chat_template_kwargs: { enable_thinking: false },
  };
  const id = `chatcmpl-${Date.now().toString(36)}`;

  if (b.stream && !wantsJson) {
    let upstream: unknown;
    try { upstream = await env.AI!.run(model, { ...input, stream: true }); } catch (e) { return mapAiError(e); }
    if (!(upstream instanceof ReadableStream)) {
      const { text, usage } = readResult(upstream);
      return sse([{ choices: [{ index: 0, delta: { content: text } }] }, ...(usage ? [{ choices: [], usage }] : [])], id, model);
    }
    return new Response(translateStream(upstream as ReadableStream<Uint8Array>, id, model), {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
    });
  }

  let result: unknown;
  try { result = await env.AI!.run(model, input); } catch (e) { return mapAiError(e); }
  let { text } = readResult(result);
  const { usage, finish } = readResult(result);
  if (wantsJson) {
    const extracted = extractJson(text);
    // Diagnostic sans le contenu (qui peut citer l'étudiant) : longueur, raison d'arrêt, forme
    if (!extracted) return json(502, { error: 'invalid_json_output', detail: { chars: text.length, finish: finish ?? null, tokens: usage?.completion_tokens ?? null, shape: shapeOf(result), starts: text.trimStart().slice(0, 1) } });
    text = extracted;
  }
  return json(200, {
    id, object: 'chat.completion', model,
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    usage: usage ?? { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  });
}

function sse(chunks: object[], id: string, model: string) {
  const body = chunks.map((c) => `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model, ...c })}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
}

/** Flux Workers AI (« data: {response} » ou fragments OpenAI) → flux SSE OpenAI. */
export function translateStream(upstream: ReadableStream<Uint8Array>, id: string, model: string): ReadableStream<Uint8Array> {
  const dec = new TextDecoder(); const enc = new TextEncoder();
  let buf = ''; let inThink = false;
  const emit = (ctrl: TransformStreamDefaultController<Uint8Array>, obj: object) =>
    ctrl.enqueue(enc.encode(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model, ...obj })}\n\n`));
  const handle = (line: string, ctrl: TransformStreamDefaultController<Uint8Array>) => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let j: Record<string, any>;
    try { j = JSON.parse(data); } catch { return; }
    let piece: string = typeof j.response === 'string' ? j.response : (j.choices?.[0]?.delta?.content ?? '');
    // Raisonnement éventuel du modèle : jamais montré à l'étudiant
    if (piece.includes('<think>')) { inThink = true; piece = piece.split('<think>')[0]; }
    if (inThink) {
      const end = piece.indexOf('</think>');
      if (end < 0) piece = ''; else { inThink = false; piece = piece.slice(end + 8); }
    }
    if (piece) emit(ctrl, { choices: [{ index: 0, delta: { content: piece } }] });
    if (j.usage) emit(ctrl, { choices: [], usage: j.usage });
  };
  return upstream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctrl) {
      buf += dec.decode(chunk, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, nl).trim(), ctrl); buf = buf.slice(nl + 1); }
    },
    flush(ctrl) {
      if (buf.trim()) handle(buf.trim(), ctrl);
      ctrl.enqueue(enc.encode('data: [DONE]\n\n'));
    },
  }));
}

async function transcribe(request: Request, env: GatewayEnv): Promise<Response> {
  let form: FormData;
  try { form = await request.formData(); } catch { return json(400, { error: 'multipart_required' }); }
  const file = form.get('file');
  if (!file || typeof file === 'string') return json(400, { error: 'file_required' });
  if (file.size > MAX_AUDIO_BYTES) return json(413, { error: 'audio_too_large' });
  const language = String(form.get('language') ?? 'fr').slice(0, 5);
  let r: unknown;
  try {
    r = await env.AI!.run(STT_MODEL, { audio: toBase64(new Uint8Array(await file.arrayBuffer())), language });
  } catch (e) { return mapAiError(e); }
  return json(200, { text: String((r as { text?: string })?.text ?? '') });
}

async function synthesize(request: Request, env: GatewayEnv): Promise<Response> {
  let b: { text?: string; lang?: string };
  try { b = await request.json() as typeof b; } catch { return json(400, { error: 'invalid_json' }); }
  const text = String(b.text ?? '').trim().slice(0, 1500);
  if (!text) return json(400, { error: 'text_required' });
  let r: unknown;
  try { r = await env.AI!.run(TTS_MODEL, { prompt: text, lang: b.lang ?? 'fr' }); } catch (e) { return mapAiError(e); }
  let audio: Uint8Array | null = null;
  if (r instanceof ReadableStream) audio = new Uint8Array(await new Response(r).arrayBuffer());
  else if (r instanceof ArrayBuffer) audio = new Uint8Array(r);
  else if (r instanceof Uint8Array) audio = r;
  else if (typeof (r as { audio?: unknown })?.audio === 'string') audio = fromBase64((r as { audio: string }).audio);
  if (!audio?.length) return json(502, { error: 'empty_audio', detail: shapeOf(r) });
  return new Response(audio, { headers: { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' } });
}

/** `path` : partie de l'URL après le préfixe de la passerelle, ex. « v1/chat/completions ». */
export async function handleAiGateway(request: Request, env: GatewayEnv, path: string): Promise<Response> {
  if (!isAuthorized(request, env)) return json(401, { error: 'unauthorized' });
  if (!env.AI) return json(503, { error: 'ai_binding_missing' });
  const p = path.replace(/^\/+|\/+$/g, '');
  const m = request.method;
  if (m === 'GET' && p === 'v1/models') return json(200, { object: 'list', data: [...CHAT_MODELS].map((id) => ({ id, object: 'model' })) });
  if (m === 'GET' && (p === 'whisper' || p === 'piper/voices')) return json(200, { ok: true });
  if (m === 'POST' && p === 'v1/chat/completions') return chat(request, env);
  if (m === 'POST' && p === 'whisper/inference') return transcribe(request, env);
  if (m === 'POST' && p === 'piper/synthesize') return synthesize(request, env);
  return json(404, { error: 'not_found' });
}
