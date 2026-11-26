import type { Db } from '../db/pool.js';
import { tooMany, forbidden } from './errors.js';

export interface Entitlements {
  plan: string | null;
  limits: { max_students: number | null; max_staff: number | null; monthly_simulations: number | null };
  features: Record<string, boolean>;
}

/** Droits effectifs = offre + surcharges définies par le Super Admin. */
export async function entitlements(db: Db, tenantId: string): Promise<Entitlements> {
  const r = (await db.query(
    `SELECT p.code, coalesce(p.limits,'{}') AS limits, coalesce(p.features,'{}') AS features, t.quota_overrides, t.feature_overrides
       FROM tenants t LEFT JOIN plans p ON p.id = t.plan_id WHERE t.id = $1`, [tenantId])).rows[0];
  if (!r) throw forbidden('tenant_not_found');
  const limits = { max_students: null, max_staff: null, monthly_simulations: null, ...r.limits, ...r.quota_overrides };
  const features = { text_mode: true, ...r.features, ...r.feature_overrides };
  return { plan: r.code, limits, features };
}

export async function usageSnapshot(db: Db, tenantId: string) {
  const r = (await db.query(
    `SELECT
       (SELECT count(*) FROM memberships WHERE tenant_id=$1 AND role='student' AND status='active')::int AS students,
       (SELECT count(*) FROM memberships WHERE tenant_id=$1 AND role IN ('admin','collaborator') AND status='active')::int AS staff,
       (SELECT count(*) FROM invitations WHERE tenant_id=$1 AND role='student' AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now())::int AS pending_students,
       (SELECT count(*) FROM invitations WHERE tenant_id=$1 AND role<>'student' AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now())::int AS pending_staff,
       (SELECT coalesce(sum(quantity),0) FROM usage_events WHERE tenant_id=$1 AND kind='simulation_started'
          AND created_at >= date_trunc('month', now()))::int AS simulations_this_month`, [tenantId])).rows[0];
  return r as { students: number; staff: number; pending_students: number; pending_staff: number; simulations_this_month: number };
}

export async function assertFeature(db: Db, tenantId: string, feature: string) {
  const e = await entitlements(db, tenantId);
  if (!e.features[feature]) throw forbidden(`feature_not_included:${feature}`);
}

export async function assertSeat(db: Db, tenantId: string, role: 'admin' | 'collaborator' | 'student') {
  const e = await entitlements(db, tenantId);
  const u = await usageSnapshot(db, tenantId);
  if (role === 'student' && e.limits.max_students != null && u.students + u.pending_students >= e.limits.max_students)
    throw tooMany('student_quota_reached', { limit: e.limits.max_students });
  if (role !== 'student' && e.limits.max_staff != null && u.staff + u.pending_staff >= e.limits.max_staff)
    throw tooMany('staff_quota_reached', { limit: e.limits.max_staff });
}

export async function assertSimulationQuota(db: Db, tenantId: string) {
  const e = await entitlements(db, tenantId);
  if (e.limits.monthly_simulations == null) return;
  const u = await usageSnapshot(db, tenantId);
  if (u.simulations_this_month >= e.limits.monthly_simulations)
    throw tooMany('simulation_quota_reached', { limit: e.limits.monthly_simulations });
}

export async function recordUsage(db: Db, tenantId: string, userId: string | null, kind: string, quantity = 1) {
  await db.query('INSERT INTO usage_events (tenant_id, user_id, kind, quantity) VALUES ($1,$2,$3,$4)', [tenantId, userId, kind, quantity]);
}
