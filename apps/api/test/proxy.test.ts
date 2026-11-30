/** Relais Cloudflare Pages → Render : en-têtes, sécurité et réveil de l'offre gratuite. */
import { describe, it, expect } from 'vitest';
import { proxyRequest, isPlatformColdStart, COLD_START_MAX_MS, type ProxyDeps } from '../../web/proxy/proxy.js';

const ENV = { API_ORIGIN: 'https://fosyco-api.onrender.com', PROXY_SHARED_SECRET: 'secret-de-test' };
const html = (status: number) => new Response('<!DOCTYPE html><title>502</title>', { status, headers: { 'content-type': 'text/html' } });
const jsonRes = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

function deps(responses: Array<Response | Error>) {
  let t = 0;
  const calls: Array<{ url: string; init: RequestInit; body: string | null }> = [];
  const d: ProxyDeps = {
    fetch: async (url, init) => {
      calls.push({ url, init, body: init.body ? new TextDecoder().decode(init.body as ArrayBuffer) : null });
      const next = responses.shift() ?? html(502);
      if (next instanceof Error) throw next;
      return next;
    },
    sleep: async (ms) => { t += ms; },
    now: () => t,
  };
  return { d, calls, elapsed: () => t };
}

const login = () => new Request('https://fosyco-campus-ai.pages.dev/api/auth/login?x=1', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'https://fosyco-campus-ai.pages.dev', 'x-fosyco-csrf': '1',
    cookie: 'fsc_session=abc', 'cf-connecting-ip': '203.0.113.7', 'x-fosyco-client-ip': '6.6.6.6', 'x-fosyco-proxy-secret': 'forgé' },
  body: JSON.stringify({ email: 'a@b.test', password: 'x' }),
});

describe('proxy Pages → Render', () => {
  it('transmet chemin, requête, Origin, CSRF, cookie, et signe l\'IP réelle', async () => {
    const { d, calls } = deps([jsonRes(200, { ok: true })]);
    const r = await proxyRequest(login(), ENV, d);
    expect(r.status).toBe(200);
    const h = new Headers(calls[0].init.headers);
    expect(calls[0].url).toBe('https://fosyco-api.onrender.com/api/auth/login?x=1');
    expect(h.get('origin')).toBe('https://fosyco-campus-ai.pages.dev');
    expect(h.get('x-fosyco-csrf')).toBe('1');
    expect(h.get('cookie')).toBe('fsc_session=abc');
    expect(h.get('x-fosyco-client-ip')).toBe('203.0.113.7'); // jamais la valeur fournie par le navigateur
    expect(h.get('x-fosyco-proxy-secret')).toBe('secret-de-test');
    expect(h.get('x-forwarded-host')).toBe('fosyco-campus-ai.pages.dev');
    expect(h.get('host')).toBeNull();
    expect(calls[0].body).toContain('a@b.test');
  });
  it('sans secret configuré, ne relaie pas un secret forgé par le navigateur', async () => {
    const { d, calls } = deps([jsonRes(200, {})]);
    await proxyRequest(login(), { API_ORIGIN: ENV.API_ORIGIN }, d);
    expect(new Headers(calls[0].init.headers).get('x-fosyco-proxy-secret')).toBeNull();
  });
  it('conserve Set-Cookie de l\'API', async () => {
    const res = jsonRes(200, {}); res.headers.append('set-cookie', 'fsc_session=xyz; HttpOnly; Secure; SameSite=Lax; Path=/');
    const { d } = deps([res]);
    expect((await proxyRequest(login(), ENV, d)).headers.get('set-cookie')).toContain('fsc_session=xyz');
  });
  it('pendant le réveil de Render, patiente puis rejoue la même requête (corps compris)', async () => {
    const { d, calls } = deps([html(502), html(503), new Error('reset'), jsonRes(401, { error: 'invalid_credentials' })]);
    const r = await proxyRequest(login(), ENV, d);
    expect(r.status).toBe(401);
    expect(calls).toHaveLength(4);
    expect(new Set(calls.map((c) => c.body)).size).toBe(1);
    expect(r.headers.get('x-fosyco-cold-start')).toBe('3');
  });
  it('ne rejoue jamais une erreur produite par l\'API (JSON)', async () => {
    const { d, calls } = deps([jsonRes(503, { error: 'ai_unavailable' })]);
    const r = await proxyRequest(login(), ENV, d);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'ai_unavailable' });
    expect(calls).toHaveLength(1);
  });
  it('abandonne proprement après le délai maximal', async () => {
    const { d, elapsed } = deps([]);
    const r = await proxyRequest(login(), ENV, d);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'api_starting' });
    expect(elapsed()).toBeLessThanOrEqual(COLD_START_MAX_MS);
    expect(elapsed()).toBeGreaterThan(COLD_START_MAX_MS - 6000);
  });
  it('API non configurée : 503 explicite', async () => {
    const { d } = deps([]);
    expect((await proxyRequest(login(), {}, d)).status).toBe(503);
  });
  it('classe correctement les réponses', () => {
    expect(isPlatformColdStart(html(502))).toBe(true);
    expect(isPlatformColdStart(new Response('', { status: 504 }))).toBe(true);
    expect(isPlatformColdStart(jsonRes(502, {}))).toBe(false);
    expect(isPlatformColdStart(html(500))).toBe(false);
    expect(isPlatformColdStart(html(404))).toBe(false);
  });
});
