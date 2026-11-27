import pg from 'pg';
import { config } from '../config.js';

export const pool = new pg.Pool({
  connectionString: config.DATABASE_URL, max: config.DB_POOL_MAX, idleTimeoutMillis: 30_000,
  ssl: config.DB_SSL ? { rejectUnauthorized: false } : undefined,
});

export type Db = pg.PoolClient;

/** Contexte de sécurité injecté dans chaque transaction (lu par les politiques RLS). */
export interface DbContext {
  userId?: string | null;
  tenantId?: string | null;
  role?: 'admin' | 'collaborator' | 'student' | null;
  isSuper?: boolean;
}

/**
 * Exécute `fn` dans une transaction où les variables app.* sont positionnées.
 * set_config(..., true) limite leur portée à la transaction : aucune fuite
 * de contexte entre deux requêtes qui réutilisent la même connexion.
 */
export async function withDb<T>(ctx: DbContext, fn: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Hébergeurs à pooler (Supabase) : on endosse le rôle applicatif pour la durée de la transaction.
    // Nom de rôle validé par la configuration (regex) : pas d'injection possible.
    if (config.DB_SET_ROLE) await client.query(`SET LOCAL ROLE ${config.DB_SET_ROLE}`);
    await client.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.tenant_id', $2, true),
              set_config('app.role', $3, true), set_config('app.is_super', $4, true)`,
      [ctx.userId ?? '', ctx.tenantId ?? '', ctx.role ?? '', ctx.isSuper ? 'on' : 'off'],
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Requête hors contexte utilisateur : seules les fonctions SECURITY DEFINER et tables publiques répondent. */
export function withAnon<T>(fn: (db: Db) => Promise<T>) {
  return withDb({}, fn);
}
