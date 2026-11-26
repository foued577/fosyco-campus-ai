import type { Db } from '../db/pool.js';
export async function audit(db: Db, tenantId: string | null, actor: string | null, action: string, target?: string, meta: object = {}) {
  await db.query('INSERT INTO audit_logs (tenant_id, actor_user_id, action, target, meta) VALUES ($1,$2,$3,$4,$5)', [tenantId, actor, action, target ?? null, meta]);
}
