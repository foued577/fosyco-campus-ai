import { Router } from 'express';
import { ah } from '../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { aiHealth } from '../ai/provider.js';
import { voiceStatus } from '../voice/services.js';

export const systemRouter = Router();

/** État des services (bannières d'indisponibilité côté interface, détails pour le Super Admin) */
systemRouter.get('/status', requireAuth, ah(async (req, res) => {
  const [ai, voice] = await Promise.all([aiHealth(), voiceStatus()]);
  const base = { ai: { available: ai.reachable && ai.modelInstalled, hosted: ai.provider !== 'none' }, voice: { stt: voice.stt, tts: voice.tts } };
  res.json(req.auth!.isSuper ? { ...base, details: { ai, voice } } : base);
}));
