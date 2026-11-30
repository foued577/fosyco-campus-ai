import { config } from '../config.js';
import { unavailable } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { internalAuthHeaders } from '../ai/internal.js';

/**
 * Services vocaux auto-hébergés (gratuits) :
 *  - STT : whisper.cpp `whisper-server` (MIT), lancé avec --convert (ffmpeg) pour accepter webm/ogg
 *  - TTS : serveur HTTP Piper (python -m piper.http_server), voix fr_FR-siwis-medium (CC BY 4.0) et fr_FR-gilles-low (CC0), cf. docs/LICENSES.md
 * Ou la passerelle interne Workers AI (même interface), hébergée sur le domaine de l'interface.
 * L'audio transite en mémoire : il n'est jamais écrit sur disque ni en base.
 */
const trim = (u: string) => u.replace(/\/$/, '');

async function ping(url: string) {
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 3000);
    const r = await fetch(url, { headers: internalAuthHeaders(url), signal: c.signal }); clearTimeout(t);
    return r.status < 500;
  } catch { return false; }
}

export async function voiceStatus() {
  if (!config.VOICE_ENABLED) return { enabled: false, stt: false, tts: false, hosted: { stt: false, tts: false } };
  const hosted = { stt: Boolean(config.WHISPER_URL), tts: Boolean(config.PIPER_URL) };
  const [stt, tts] = await Promise.all([
    hosted.stt ? ping(trim(config.WHISPER_URL) + '/') : Promise.resolve(false),
    hosted.tts ? ping(trim(config.PIPER_URL) + '/voices') : Promise.resolve(false),
  ]);
  return { enabled: true, stt, tts, hosted };
}

export async function transcribe(audio: Buffer, mime: string, filename: string): Promise<string> {
  if (!config.WHISPER_URL) throw unavailable('stt_unavailable');
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), filename);
  form.append('language', 'fr');
  form.append('response_format', 'json');
  form.append('temperature', '0');
  let r: Response;
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 120_000);
    r = await fetch(trim(config.WHISPER_URL) + '/inference', { method: 'POST', headers: internalAuthHeaders(config.WHISPER_URL), body: form, signal: c.signal }); clearTimeout(t);
  } catch (err) { logger.warn({ err }, 'whisper unreachable'); throw unavailable('stt_unavailable'); }
  if (!r.ok) { logger.warn({ status: r.status, text: (await r.text().catch(() => '')).slice(0, 300) }, 'whisper error'); throw unavailable(r.status === 429 ? 'ai_quota' : 'stt_error'); }
  const j = await r.json() as { text?: string };
  return (j.text ?? '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
}

/** Audio synthétisé : WAV (Piper) ou MP3 (passerelle Workers AI), selon le service. */
export async function synthesize(text: string, voice: string): Promise<{ audio: ArrayBuffer; contentType: string }> {
  if (!config.PIPER_URL) throw unavailable('tts_unavailable');
  let r: Response;
  try {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 60_000);
    r = await fetch(trim(config.PIPER_URL) + '/synthesize', {
      method: 'POST', headers: { 'content-type': 'application/json', ...internalAuthHeaders(config.PIPER_URL) }, body: JSON.stringify({ text, voice, lang: 'fr' }), signal: c.signal,
    }); clearTimeout(t);
  } catch (err) { logger.warn({ err }, 'piper unreachable'); throw unavailable('tts_unavailable'); }
  if (!r.ok) { logger.warn({ status: r.status, text: (await r.text().catch(() => '')).slice(0, 300) }, 'piper error'); throw unavailable(r.status === 429 ? 'ai_quota' : 'tts_error'); }
  const contentType = (r.headers.get('content-type') ?? 'audio/wav').split(';')[0];
  return { audio: await r.arrayBuffer(), contentType: /^audio\//.test(contentType) ? contentType : 'audio/wav' };
}
