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
  /** Origines supplémentaires (séparées par des virgules) ; l'origine de PUBLIC_URL est toujours autorisée */
  ALLOWED_ORIGINS: z.string().default(''),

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
  /** Clé d'API Brevo (envoi par HTTPS, utilisable sur Render Free) ; prioritaire sur SMTP_URL */
  BREVO_API_KEY: z.string().trim().min(10).optional().or(z.literal('').transform(() => undefined)),
  MAIL_REPLY_TO: z.string().trim().optional().transform((v) => v || undefined),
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

const REQUIRED_IN_PROD = ['PUBLIC_URL', 'DATABASE_URL', 'DATABASE_OWNER_URL', 'AI_PROVIDER'] as const;

/** Origine normalisée (schéma + hôte en minuscules + port non standard, sans chemin ni « / » final), ou null. */
export function toOrigin(value: string): string | null {
  try {
    const u = new URL(value.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.origin;
  } catch { return null; }
}

/**
 * Origines autorisées pour les requêtes modifiantes (contrôle CSRF de l'en-tête Origin).
 * L'origine de PUBLIC_URL (l'interface elle-même) est toujours incluse ; ALLOWED_ORIGINS ajoute
 * d'éventuels domaines supplémentaires (domaine personnalisé, préproduction…).
 * Les entrées sont normalisées : « https://Site.pages.dev/ » devient « https://site.pages.dev ».
 */
export function parseAllowedOrigins(raw: string | undefined, publicUrl: string) {
  const origins = new Set<string>();
  const invalid: string[] = [];
  const pub = toOrigin(publicUrl);
  if (pub) origins.add(pub);
  for (const part of (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const o = toOrigin(part);
    if (o) origins.add(o); else invalid.push(part);
  }
  return { origins: [...origins], invalid };
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const env = { ...source };
  // Valeurs historiques du développement local : WHISPER_URL / PIPER_URL par défaut en dev
  if (env.NODE_ENV !== 'production') {
    env.WHISPER_URL ??= 'http://localhost:8178';
    env.PIPER_URL ??= 'http://localhost:5050';
  }
  const c = schema.parse(env);
  if (c.NODE_ENV === 'production') {
    const missing = REQUIRED_IN_PROD.filter((k) => !source[k]);
    if (missing.length) throw new Error(`Variables d'environnement manquantes en production : ${missing.join(', ')}`);
    if (/localhost|127\.0\.0\.1/.test(c.PUBLIC_URL)) throw new Error('PUBLIC_URL ne doit pas pointer vers localhost en production');
    if (c.AI_PROVIDER === 'openai' && !c.OPENAI_BASE_URL) throw new Error('AI_PROVIDER=openai exige OPENAI_BASE_URL');
  }
  // Une entrée illisible (ex. le nom de la variable collé à la place de sa valeur) bloquerait
  // silencieusement toutes les connexions : on refuse de démarrer avec un message explicite.
  const { origins, invalid } = parseAllowedOrigins(source.ALLOWED_ORIGINS, c.PUBLIC_URL);
  if (invalid.length) {
    throw new Error(`ALLOWED_ORIGINS contient des valeurs qui ne sont pas des origines http(s) : ${invalid.map((v) => JSON.stringify(v)).join(', ')}. `
      + 'Attendu : une ou plusieurs URL séparées par des virgules, ex. https://fosyco-campus-ai.pages.dev');
  }
  return { ...c, allowedOrigins: origins };
}

export const config = loadConfig();
export const isProd = config.NODE_ENV === 'production';
export const allowedOrigins = config.allowedOrigins;
