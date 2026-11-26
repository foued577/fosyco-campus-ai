import 'dotenv/config';
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  PUBLIC_URL: z.string().url().default('http://localhost:5173'),
  /** Origines autorisées (séparées par des virgules) pour les requêtes avec cookies */
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().default('postgres://fosyco_app:app_dev_pw@localhost:5432/fosyco'),
  /** Utilisé uniquement par les migrations et le seed */
  DATABASE_OWNER_URL: z.string().default('postgres://fosyco_owner:owner_dev_pw@localhost:5432/fosyco'),
  SESSION_TTL_HOURS: z.coerce.number().default(24 * 7),
  COOKIE_SECURE: bool.default(false),

  /** Fournisseur IA : 'ollama' (par défaut, auto-hébergé) */
  AI_PROVIDER: z.enum(['ollama']).default('ollama'),
  OLLAMA_URL: z.string().default('http://localhost:11434'),
  OLLAMA_MODEL: z.string().default('qwen2.5:7b-instruct'),
  OLLAMA_EVAL_MODEL: z.string().optional(),
  AI_TIMEOUT_MS: z.coerce.number().default(180_000),
  AI_MAX_CONCURRENCY: z.coerce.number().default(2),

  /** Reconnaissance vocale : serveur whisper.cpp (whisper-server) */
  WHISPER_URL: z.string().default('http://localhost:8178'),
  /** Synthèse vocale : serveur Piper (python -m piper.http_server) */
  PIPER_URL: z.string().default('http://localhost:5050'),
  VOICE_ENABLED: bool.default(true),

  /** E-mails : SMTP optionnel. Sans SMTP, les liens d'invitation s'affichent à l'admin. */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('FoSyCo Campus AI <no-reply@localhost>'),

  SUPER_ADMIN_EMAIL: z.string().email().optional(),
  SUPER_ADMIN_PASSWORD: z.string().min(12).optional(),
  LOG_LEVEL: z.string().default('info'),
  /** Requêtes API par minute et par session (ou par IP si non connecté) */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().default(300),
});

export const config = schema.parse(process.env);
export const isProd = config.NODE_ENV === 'production';
export const allowedOrigins = config.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
