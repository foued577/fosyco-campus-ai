/**
 * Cloudflare Pages Function : relaie /api/* vers l'API (Render) sur la même origine que l'interface.
 * - Le cookie de session reste « first-party » (SameSite=Lax, aucun CORS nécessaire).
 * - L'IP réelle du visiteur est transmise, signée par un secret partagé (limitation de débit juste).
 * - Les réponses (y compris le flux SSE des entretiens) sont relayées sans mise en tampon.
 * Variables (Pages → Settings → Variables and Secrets) : API_ORIGIN, PROXY_SHARED_SECRET (secret).
 */
interface Env { API_ORIGIN: string; PROXY_SHARED_SECRET: string }
interface Ctx { request: Request; env: Env }

export const onRequest = async ({ request, env }: Ctx): Promise<Response> => {
  if (!env.API_ORIGIN) return new Response(JSON.stringify({ error: 'api_not_configured' }), { status: 503, headers: { 'content-type': 'application/json' } });
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, env.API_ORIGIN);
  const headers = new Headers(request.headers);
  // On n'accepte jamais ces en-têtes venant du navigateur : seul ce proxy les pose.
  headers.delete('x-fosyco-client-ip');
  headers.delete('x-fosyco-proxy-secret');
  headers.delete('host');
  headers.set('x-fosyco-client-ip', request.headers.get('cf-connecting-ip') ?? '');
  if (env.PROXY_SHARED_SECRET) headers.set('x-fosyco-proxy-secret', env.PROXY_SHARED_SECRET);
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', 'https');
  const hasBody = !['GET', 'HEAD'].includes(request.method);
  let res: Response;
  try {
    res = await fetch(target.toString(), { method: request.method, headers, body: hasBody ? request.body : undefined, redirect: 'manual' });
  } catch {
    return new Response(JSON.stringify({ error: 'network_error' }), { status: 502, headers: { 'content-type': 'application/json' } });
  }
  const out = new Response(res.body, res);
  out.headers.set('cache-control', out.headers.get('cache-control') ?? 'no-store');
  return out;
};
