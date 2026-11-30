/**
 * Relais /api/* → API (Render), utilisé par la Pages Function `functions/api/[[path]].ts`.
 *
 * Réveil de Render (offre gratuite, mise en veille après 15 min) : pendant le démarrage, la
 * plateforme répond par une page HTML d'erreur 502/503/504 sans que la requête atteigne l'API.
 * Dans ce cas seulement, on patiente et on renvoie la même requête (corps mis en tampon), jusqu'à
 * COLD_START_MAX_MS. Les erreurs produites par l'API elle-même (JSON, ex. 503 « ai_unavailable »)
 * ne sont jamais rejouées.
 */
export interface ProxyEnv { API_ORIGIN?: string; PROXY_SHARED_SECRET?: string }
export interface ProxyDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export const COLD_START_MAX_MS = 90_000;
const BACKOFF_MS = [1000, 2000, 3000, 5000];
const json = (status: number, body: object, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });

/** Réponse de la plateforme d'hébergement (et non de l'API) : à rejouer. */
export function isPlatformColdStart(res: Response): boolean {
  if (![502, 503, 504].includes(res.status)) return false;
  return !(res.headers.get('content-type') ?? '').includes('application/json');
}

export function buildUpstreamHeaders(request: Request, env: ProxyEnv): Headers {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  // On n'accepte jamais ces en-têtes venant du navigateur : seul ce proxy les pose.
  headers.delete('x-fosyco-client-ip');
  headers.delete('x-fosyco-proxy-secret');
  headers.delete('host');
  headers.set('x-fosyco-client-ip', request.headers.get('cf-connecting-ip') ?? '');
  if (env.PROXY_SHARED_SECRET) headers.set('x-fosyco-proxy-secret', env.PROXY_SHARED_SECRET);
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', 'https');
  return headers;
}

export async function proxyRequest(request: Request, env: ProxyEnv, deps: ProxyDeps): Promise<Response> {
  if (!env.API_ORIGIN) return json(503, { error: 'api_not_configured' });
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, env.API_ORIGIN).toString();
  const headers = buildUpstreamHeaders(request, env);
  const hasBody = !['GET', 'HEAD'].includes(request.method);
  // Corps mis en tampon pour pouvoir rejouer la requête (limites de l'API : quelques Mo au plus).
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const started = deps.now();
  let attempt = 0;
  for (;;) {
    let res: Response | null = null;
    try {
      res = await deps.fetch(target, { method: request.method, headers, body, redirect: 'manual' });
    } catch { res = null; }

    if (res && !isPlatformColdStart(res)) {
      const out = new Response(res.body, res);
      if (!out.headers.has('cache-control')) out.headers.set('cache-control', 'no-store');
      if (attempt > 0) out.headers.set('x-fosyco-cold-start', String(attempt));
      return out;
    }
    const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
    if (deps.now() - started + wait > COLD_START_MAX_MS) {
      return json(503, { error: 'api_starting' }, { 'retry-after': '15' });
    }
    attempt++;
    await deps.sleep(wait);
  }
}
