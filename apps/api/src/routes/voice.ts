import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { ah, parse } from '../lib/http.js';
import { requireRole, dbFor } from '../auth/middleware.js';
import { assertFeature, recordUsage } from '../lib/quotas.js';
import { voiceStatus, transcribe, synthesize } from '../voice/services.js';
import { badRequest, forbidden } from '../lib/errors.js';

export const voiceRouter = Router();
const student = requireRole('student');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });
const AUDIO = /^audio\/(webm|ogg|wav|x-wav|wave|mpeg|mp4|aac)(;.*)?$/;

/** Voix Piper proposées (identifiants des modèles installés sur le serveur TTS) */
export const VOICES = { female: 'fr_FR-siwis-medium', male: 'fr_FR-gilles-low' } as const;

voiceRouter.get('/status', requireRole('student', 'admin', 'collaborator'), ah(async (_req, res) => {
  res.json({ ...(await voiceStatus()), voices: VOICES });
}));

voiceRouter.post('/stt', student, upload.single('audio'), ah(async (req, res) => {
  const f = req.file;
  if (!f) throw badRequest('audio_required');
  if (!AUDIO.test(f.mimetype)) throw badRequest('unsupported_audio');
  await dbFor(req, async (db) => {
    await assertFeature(db, req.auth!.tenantId!, 'voice_mode');
    const c = (await db.query(`SELECT granted FROM consents WHERE user_id=$1 AND kind='microphone' ORDER BY created_at DESC LIMIT 1`, [req.auth!.userId])).rows[0];
    if (!c?.granted) throw forbidden('microphone_consent_required');
  });
  const text = await transcribe(f.buffer, f.mimetype.split(';')[0], f.originalname || 'audio.webm');
  await dbFor(req, (db) => recordUsage(db, req.auth!.tenantId!, req.auth!.userId, 'stt_requests', 1));
  res.json({ text });
}));

voiceRouter.post('/tts', student, ah(async (req, res) => {
  const b = parse(z.object({ text: z.string().trim().min(1).max(1500), voice: z.enum(['female', 'male']).default('female') }), req.body);
  await dbFor(req, (db) => assertFeature(db, req.auth!.tenantId!, 'voice_mode'));
  const { audio, contentType } = await synthesize(b.text, VOICES[b.voice]);
  await dbFor(req, (db) => recordUsage(db, req.auth!.tenantId!, req.auth!.userId, 'tts_chars', b.text.length));
  res.set({ 'Content-Type': contentType, 'Cache-Control': 'no-store' }).send(Buffer.from(audio));
}));
