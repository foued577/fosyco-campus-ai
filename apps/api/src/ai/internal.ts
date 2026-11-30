import { config, toOrigin } from '../config.js';

/**
 * En-têtes pour un service IA/voix. Si le service est la passerelle interne hébergée sur le même
 * domaine que l'interface (Cloudflare Pages → Workers AI), on joint le secret partagé du proxy.
 * Le secret n'est jamais envoyé à un autre domaine.
 */
export function internalAuthHeaders(serviceUrl: string): Record<string, string> {
  const secret = config.PROXY_SHARED_SECRET;
  if (!secret || !serviceUrl) return {};
  const target = toOrigin(serviceUrl);
  return target && target === toOrigin(config.PUBLIC_URL) ? { 'x-fosyco-proxy-secret': secret } : {};
}

/** Objet JSON contenu dans une réponse de modèle (réflexion <think>, blocs ```json, texte autour). */
export function extractJson(text: string): string | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
  try { JSON.parse(cleaned); return cleaned; } catch { /* on cherche l'objet */ }
  const start = cleaned.indexOf('{'); const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  const candidate = cleaned.slice(start, end + 1);
  try { JSON.parse(candidate); return candidate; } catch { return null; }
}
