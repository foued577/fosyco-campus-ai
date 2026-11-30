/**
 * Passerelle IA interne (Workers AI) réservée à l'API : voir proxy/ai-gateway.ts.
 * Liaison requise : Pages → Settings → Bindings → Workers AI, nom de variable « AI ».
 */
import { handleAiGateway, type GatewayEnv } from '../../../proxy/ai-gateway';

interface Ctx { request: Request; env: GatewayEnv }

export const onRequest = ({ request, env }: Ctx): Promise<Response> => {
  const path = new URL(request.url).pathname.replace(/^\/internal\/ai\/?/, '');
  return handleAiGateway(request, env, path);
};
