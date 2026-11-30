/**
 * Cloudflare Pages Function : relaie /api/* vers l'API (Render) sur la même origine que l'interface.
 * - Le cookie de session reste « first-party » (SameSite=Lax, aucun CORS nécessaire).
 * - L'IP réelle du visiteur est transmise, signée par un secret partagé (limitation de débit juste).
 * - Les réponses (y compris le flux SSE des entretiens) sont relayées sans mise en tampon.
 * - Pendant le réveil de Render (offre gratuite), la requête est patientée puis rejouée.
 * Variables (Pages → Settings → Variables and Secrets) : API_ORIGIN, PROXY_SHARED_SECRET (secret).
 */
import { proxyRequest, type ProxyEnv } from '../../proxy/proxy';

interface Ctx { request: Request; env: ProxyEnv }

export const onRequest = ({ request, env }: Ctx): Promise<Response> =>
  proxyRequest(request, env, {
    fetch: (input, init) => fetch(input, init),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
  });
