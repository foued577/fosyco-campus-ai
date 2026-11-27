import 'dotenv/config';
import { z } from 'zod';

/**
 * Configuration centralisée. Toutes les adresses viennent des variables d'environnement.
 * Les valeurs par défaut « localhost » ne servent qu'au développement : en production,
 * les variables marquées REQUIRED_IN_PROD doivent être fournies, sinon le démarrage échoue.
 */
const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
const optionalUrl = z.string().trim().optional().transform((v) => (v ? v.replace(/\/$/, '') : ''));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  /** URL publique de l'interface (liens d'invitation, de réinitialisation) */
  PUBLIC_URL: z.string().url().default('http://localhost:5173'),
  /** Origines autorisées (séparées par des virgules) pour les requêtes modifiantes */
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),

  // --- Base de données ---------------------------------------------------
  DATABASE_URL: z.string().default('postgres://fosyco_app:app_dev_pw@localhost:5432/fosyco'),
  /** Rôle propriétaire : migrations et données de référence uniquement */
  DATABASE_OWNER_URL: z.string().default('postgres://fosyco_owner:owner_dev_pw@localhost:5432/fosyco'),
  /**
   * Rôle à endosser dans chaque transaction (SET LOCAL ROLE). À utiliser quand l'hébergeur
   * n'accepte pas de connexion directe avec le rôle applicatif (ex. pooler Supabase) :
   * la RLS s'applique alors exactement comme avec une connexion fosyco_app.
   */
  DB_SET_ROLE: z.string().regex(/^[a-z_][a-z0-9_]*$/).optional(),
  DB_SSL: bool.default(false),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(20),
  /** Exécuter migrations + seed au démarrage de l'API (désactivable si fait par la CI) */
  MIGRATE_ON_START: bool.default(true),

  SESSION_TTL_HOURS: z.coerce.number().default(24 * 7),
  COOKIE_SECURE: bool.default(false),
  /** Nombre de proxys de confiance devant l'API (Render = 1) */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  /** Secret partagé avec le proxy frontal (Cloudflare Pages) pour transmettre l'IP réelle du client */
  PROXY_SHARED_SECRET: z.string().min(24).optional(),

  // --- Intelligence artificielle ------------------------------------------
  /**
   * ollama : serveur Ollama (local ou distant privé)
   * openai : toute API compatible OpenAI /v1/chat/completions (vLLM, llama.cpp, LM Studio, fournisseur externe)
   * none   : IA non hébergée — les fonctions IA répondent « indisponible », le reste fonctionne
   */
  AI_PROVIDER: z.enum(['ollama', 'openai', 'none']).default('ollama'),
  OLLAMA_URL: z.string().default('http://localhost:11434'),
  OLLAMA_MODEL: z.string().default('qwen2.5:7b-instruct'),
  OLLAMA_EVAL_MODEL: z.string().optional(),
  /** Authentification facultative si le serveur Ollama distant est derrière un proxy protégé */
  OLLAMA_AUTH_HEADER: z.string().optional(),
  OPENAI_BASE_URL: optionalUrl,
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('qwen2.5-7b-instruct'),
  AI_TIMEOUT_MS: z.coerce.number().default(180_000),
  AI_MAX_CONCURRENCY: z.coerce.number().default(2),

  // --- Voix (vide = service non hébergé, modes vocal/avatar désactivés proprement) ---
  WHISPER_URL: optionalUrl,
  PIPER_URL: optionalUrl,
  VOICE_ENABLED: bool.default(true),

  // --- Divers ----------------------------------------------------------------
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('FoSyCo Campus AI <no-reply@fosyco.invalid>'),
  SUPER_ADMIN_EMAIL: z.string().email().optional(),
  SUPER_ADMIN_PASSWORD: z.string().min(10).optional(),
  LOG_LEVEL: z.string().default('info'),
  /** Requêtes API par minute et par session (ou par IP si non connecté) */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().default(300),
  /** Documents étudiants (stockés en base) : taille max et nombre max par étudiant */
  DOCUMENT_MAX_MB: z.coerce.number().min(1).max(20).default(5),
  DOCUMENT_MAX_COUNT: z.coerce.number().int().min(0).max(50).default(10),
});

const REQUIRED_IN_PROD = ['PUBLIC_URL', 'ALLOWED_ORIGINS', 'DATABASE_URL', 'DATABASE_OWNER_URL', 'AI_PROVIDER'] as const;

function load() {
  const env = { ...process.env };
  // Valeurs historiques du développement local : WHISPER_URL / PIPER_URL par défaut en dev
  if (env.NODE_ENV !== 'production') {
    env.WHISPER_URL ??= 'http://localhost:8178';
    env.PIPER_URL ??= 'http://localhost:5050';
  }
  const c = schema.parse(env);
  if (c.NODE_ENV === 'production') {
    const missing = REQUIRED_IN_PROD.filter((k) => !process.env[k]);
    if (missing.length) throw new Error(`Variables d'environnement manquantes en production : ${missing.join(', ')}`);
    if (/localhost|127\.0\.0\.1/.test(c.PUBLIC_URL)) throw new Error('PUBLIC_URL ne doit pas pointer vers localhost en production');
    if (c.AI_PROVIDER === 'openai' && !c.OPENAI_BASE_URL) throw new Error('AI_PROVIDER=openai exige OPENAI_BASE_URL');
  }
  return c;
}

export const config = load();
export const isProd = config.NODE_ENV === 'production';
export const allowedOrigins = config.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
