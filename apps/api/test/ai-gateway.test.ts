/** Passerelle Workers AI (Cloudflare Pages) et intégration côté API. */
import { describe, it, expect } from 'vitest';
import { handleAiGateway, extractJson, translateStream, mapAiError, type AiBinding } from '../../web/proxy/ai-gateway.js';
import { internalAuthHeaders, extractJson as apiExtractJson } from '../src/ai/internal.js';
import { config } from '../src/config.js';

const SECRET = 'secret-partage-de-test-1234';
const MODEL = '@cf/google/gemma-4-26b-a4b-it';
type Call = { model: string; input: Record<string, unknown> };

function fakeAi(impl: (model: string, input: Record<string, unknown>) => unknown) {
  const calls: Call[] = [];
  const AI: AiBinding = { run: async (model, input) => { calls.push({ model, input }); return impl(model, input); } };
  return { AI, calls };
}
const req = (path: string, init: RequestInit & { secret?: string | null } = {}) => {
  const headers = new Headers(init.headers);
  if (init.secret !== null) headers.set('x-fosyco-proxy-secret', init.secret ?? SECRET);
  return new Request(`https://fosyco-campus-ai.pages.dev/internal/ai/${path}`, { ...init, headers });
};
const post = (path: string, body: object, secret?: string | null) =>
  req(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' }, secret });
const streamOf = (lines: string[]) => new ReadableStream<Uint8Array>({
  start(c) { const e = new TextEncoder(); for (const l of lines) c.enqueue(e.encode(l)); c.close(); },
});
const readAll = async (s: ReadableStream<Uint8Array>) => new Response(s).text();
const deltas = (sseText: string) => sseText.split('\n\n').filter((b) => b.startsWith('data: {'))
  .map((b) => JSON.parse(b.slice(6))).map((j) => j.choices?.[0]?.delta?.content ?? '').join('');

describe('passerelle : authentification', () => {
  it('refuse sans secret, avec un mauvais secret, ou si le secret serveur est absent/trop court', async () => {
    const { AI } = fakeAi(() => ({ response: 'x' }));
    expect((await handleAiGateway(post('v1/chat/completions', {}, null), { AI, PROXY_SHARED_SECRET: SECRET }, 'v1/chat/completions')).status).toBe(401);
    expect((await handleAiGateway(post('v1/chat/completions', {}, 'mauvais-secret-de-meme-taille'), { AI, PROXY_SHARED_SECRET: SECRET }, 'v1/chat/completions')).status).toBe(401);
    expect((await handleAiGateway(post('v1/chat/completions', {}), { AI, PROXY_SHARED_SECRET: '' }, 'v1/chat/completions')).status).toBe(401);
    expect((await handleAiGateway(post('v1/chat/completions', {}, 'court'), { AI, PROXY_SHARED_SECRET: 'court' }, 'v1/chat/completions')).status).toBe(401);
  });
  it('accepte aussi « Authorization: Bearer »', async () => {
    const { AI } = fakeAi(() => ({}));
    const r = req('v1/models', { secret: null, headers: { authorization: `Bearer ${SECRET}` } });
    expect((await handleAiGateway(r, { AI, PROXY_SHARED_SECRET: SECRET }, 'v1/models')).status).toBe(200);
  });
  it('503 explicite si la liaison Workers AI manque', async () => {
    const r = await handleAiGateway(req('v1/models'), { PROXY_SHARED_SECRET: SECRET }, 'v1/models');
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'ai_binding_missing' });
  });
});

describe('passerelle : texte', () => {
  const env = (impl: Parameters<typeof fakeAi>[0]) => { const f = fakeAi(impl); return { env: { AI: f.AI, PROXY_SHARED_SECRET: SECRET }, calls: f.calls }; };

  it('réponse unique au format OpenAI, max_tokens par défaut relevé', async () => {
    const { env: e, calls } = env(() => ({ response: 'Bonjour, présentez-vous.', usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
    const r = await handleAiGateway(post('v1/chat/completions', { model: MODEL, messages: [{ role: 'user', content: 'Salut' }] }), e, 'v1/chat/completions');
    const j = await r.json();
    expect(j.choices[0].message.content).toBe('Bonjour, présentez-vous.');
    expect(j.usage.total_tokens).toBe(15);
    expect(calls[0].input.max_tokens).toBe(1024);
    expect(calls[0].input.max_completion_tokens).toBe(1024);
    expect(calls[0].input.chat_template_kwargs).toEqual({ enable_thinking: false });
  });
  it('accepte aussi le format de résultat compatible OpenAI', async () => {
    const { env: e } = env(() => ({ choices: [{ message: { content: 'Texte' } }] }));
    const j = await (await handleAiGateway(post('v1/chat/completions', { model: MODEL, messages: [{ role: 'user', content: 'x' }] }), e, 'v1/chat/completions')).json();
    expect(j.choices[0].message.content).toBe('Texte');
  });
  it('refuse un modèle hors liste (protège le quota gratuit)', async () => {
    const { env: e, calls } = env(() => ({}));
    const r = await handleAiGateway(post('v1/chat/completions', { model: '@cf/moonshotai/kimi-k2.6', messages: [{ role: 'user', content: 'x' }] }), e, 'v1/chat/completions');
    expect(r.status).toBe(404);
    expect(calls).toHaveLength(0);
  });
  it('JSON contraint : consigne de schéma ajoutée et objet extrait du texte', async () => {
    const { env: e, calls } = env(() => ({ response: '<think>je réfléchis</think>\n```json\n{"overall_score": 72}\n```' }));
    const r = await handleAiGateway(post('v1/chat/completions', {
      model: MODEL, messages: [{ role: 'user', content: 'Évalue' }],
      response_format: { type: 'json_schema', json_schema: { name: 'result', schema: { type: 'object', properties: { overall_score: { type: 'integer' } } } } },
    }), e, 'v1/chat/completions');
    const j = await r.json();
    expect(JSON.parse(j.choices[0].message.content)).toEqual({ overall_score: 72 });
    const msgs = calls[0].input.messages as { role: string; content: string }[];
    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('overall_score');
    expect(calls[0].input.max_tokens).toBe(8192);
  });
  it('JSON contraint inexploitable : 502 invalid_json_output', async () => {
    const { env: e } = env(() => ({ response: 'Désolé, je ne peux pas.' }));
    const r = await handleAiGateway(post('v1/chat/completions', { model: MODEL, messages: [{ role: 'user', content: 'x' }], response_format: { type: 'json_schema', json_schema: { schema: {} } } }), e, 'v1/chat/completions');
    expect(r.status).toBe(502);
  });
  it('flux : format natif Workers AI → SSE OpenAI, réflexion masquée', async () => {
    const { env: e } = env(() => streamOf([
      'data: {"response":"<think>plan"}\n', 'data: {"response":" secret</think>Bon"}\n\n',
      'data: {"response":"jour"}\n\ndata: {"response":" !"}\n\n', 'data: {"response":"","usage":{"prompt_tokens":3,"completion_tokens":2}}\n\n', 'data: [DONE]\n\n',
    ]));
    const r = await handleAiGateway(post('v1/chat/completions', { model: MODEL, stream: true, messages: [{ role: 'user', content: 'x' }] }), e, 'v1/chat/completions');
    expect(r.headers.get('content-type')).toBe('text/event-stream');
    const text = await r.text();
    expect(deltas(text)).toBe('Bonjour !');
    expect(text).toContain('"usage"');
    expect(text.trim().endsWith('data: [DONE]')).toBe(true);
  });
  it('flux : fragments au format OpenAI également traduits', async () => {
    const out = await readAll(translateStream(streamOf(['data: {"choices":[{"delta":{"content":"Sa"}}]}\n', 'data: {"choices":[{"delta":{"content":"lut"}}]}\n']), 'id', MODEL));
    expect(deltas(out)).toBe('Salut');
  });
  it('quota gratuit du jour dépassé : 429 daily_quota', async () => {
    const { env: e } = env(() => { throw new Error('AiError: 3036: Account limited: you have used up your daily free allocation of 10,000 neurons'); });
    const r = await handleAiGateway(post('v1/chat/completions', { model: MODEL, messages: [{ role: 'user', content: 'x' }] }), e, 'v1/chat/completions');
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ error: 'daily_quota' });
  });
  it('autres erreurs : 502 sans plantage', async () => {
    expect(mapAiError(new Error('boom')).status).toBe(502);
  });
});

describe('passerelle : voix', () => {
  it('transcription : audio en base64 vers Whisper, langue transmise', async () => {
    const { AI, calls } = fakeAi(() => ({ text: ' Je souhaite étudier à Lyon. ' }));
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }), 'a.webm');
    form.append('language', 'fr');
    const r = await handleAiGateway(req('whisper/inference', { method: 'POST', body: form }), { AI, PROXY_SHARED_SECRET: SECRET }, 'whisper/inference');
    expect(await r.json()).toEqual({ text: ' Je souhaite étudier à Lyon. ' });
    expect(calls[0].model).toBe('@cf/openai/whisper-large-v3-turbo');
    expect(calls[0].input).toEqual({ audio: 'AQIDBA==', language: 'fr' });
  });
  it('synthèse : MP3 renvoyé (base64 ou flux binaire)', async () => {
    for (const out of [{ audio: btoa('ID3fake') }, streamOf(['ID3fake'])]) {
      const { AI, calls } = fakeAi(() => out);
      const r = await handleAiGateway(post('piper/synthesize', { text: 'Bonjour', voice: 'fr_FR-siwis-medium', lang: 'fr' }), { AI, PROXY_SHARED_SECRET: SECRET }, 'piper/synthesize');
      expect(r.headers.get('content-type')).toBe('audio/mpeg');
      expect(await r.text()).toBe('ID3fake');
      expect(calls[0].input).toEqual({ prompt: 'Bonjour', lang: 'fr' });
    }
  });
  it('sondes de santé', async () => {
    const { AI } = fakeAi(() => ({}));
    for (const p of ['whisper', 'piper/voices', 'v1/models']) {
      expect((await handleAiGateway(req(p), { AI, PROXY_SHARED_SECRET: SECRET }, p)).status).toBe(200);
    }
  });
});

describe('API : appel de la passerelle', () => {
  it('extraction JSON identique des deux côtés', () => {
    for (const t of ['{"a":1}', 'Voici :\n```json\n{"a":1}\n```', '<think>x</think>{"a":1} fin']) {
      expect(extractJson(t)).toBe(apiExtractJson(t));
      expect(JSON.parse(apiExtractJson(t)!)).toEqual({ a: 1 });
    }
    expect(apiExtractJson('pas de json')).toBeNull();
  });
  it('le secret n\'est joint qu\'aux services hébergés sur le domaine de l\'interface', () => {
    const original = config.PROXY_SHARED_SECRET;
    (config as { PROXY_SHARED_SECRET: string }).PROXY_SHARED_SECRET = SECRET;
    try {
      expect(internalAuthHeaders(`${config.PUBLIC_URL}/internal/ai/v1`)).toEqual({ 'x-fosyco-proxy-secret': SECRET });
      expect(internalAuthHeaders('https://api.groq.com/openai/v1')).toEqual({});
      expect(internalAuthHeaders('http://localhost:11434')).toEqual({});
      expect(internalAuthHeaders('')).toEqual({});
    } finally { (config as { PROXY_SHARED_SECRET: string }).PROXY_SHARED_SECRET = original; }
  });
});
