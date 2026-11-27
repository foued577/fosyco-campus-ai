import { describe, it, expect, beforeAll } from 'vitest';
import pg from 'pg';
import { agent, appClient, createTenant, login, superAgent } from './helpers.js';

let A: Awaited<ReturnType<typeof createTenant>>;
let B: Awaited<ReturnType<typeof createTenant>>;

beforeAll(async () => {
  A = await createTenant('ecole-a', 'professional');
  B = await createTenant('ecole-b', 'starter');
});

describe('authentification', () => {
  it('refuse un mauvais mot de passe sans révéler si le compte existe', async () => {
    const r1 = await agent().post('/api/auth/login', { email: 'admin@ecole-a.test', password: 'faux-mot-de-passe' });
    const r2 = await agent().post('/api/auth/login', { email: 'inconnu@nulle-part.test', password: 'faux-mot-de-passe' });
    expect(r1.status).toBe(401); expect(r2.status).toBe(401);
    expect(r1.body.error).toBe(r2.body.error);
  });
  it('exige l\'en-tête CSRF sur les requêtes modifiantes', async () => {
    const r = await A.admin.raw.patch('/api/tenant').send({ name: 'Piratage' });
    expect(r.status).toBe(403);
  });
  it('rejette une origine non autorisée', async () => {
    const r = await A.admin.raw.patch('/api/tenant').set('x-fosyco-csrf', '1').set('origin', 'https://evil.example').send({ name: 'x' });
    expect(r.status).toBe(403);
  });
  it('/me renvoie rôle et établissement', async () => {
    const me = (await A.s1.get('/api/auth/me')).body;
    expect(me.role).toBe('student');
    expect(me.tenant.slug).toBe('ecole-a');
  });
  it('déconnexion révoque la session côté serveur', async () => {
    const a = await login('s2@ecole-b.test', 'Password-123456');
    await a.post('/api/auth/logout');
    expect((await a.get('/api/auth/me')).status).toBe(401);
  });
  it('une invitation ne peut être utilisée qu\'une fois', async () => {
    const inv = await A.admin.post('/api/tenant/invitations', { invitations: [{ email: 'once@ecole-a.test', role: 'student' }] });
    const tok = inv.body.results[0].link.split('/invite/')[1];
    const ok = await agent().post(`/api/public/invitations/${tok}/accept`, { display_name: 'X', password: 'Password-123456', accept_privacy: true });
    expect(ok.status).toBe(200);
    const again = await agent().post(`/api/public/invitations/${tok}/accept`, { display_name: 'Y', password: 'Password-123456', accept_privacy: true });
    expect(again.status).toBe(400);
  });
});

describe('rôles et permissions', () => {
  it('un étudiant ne peut pas accéder à l\'administration', async () => {
    expect((await A.s1.get('/api/tenant/members')).status).toBe(403);
    expect((await A.s1.get('/api/super/tenants')).status).toBe(403);
  });
  it('un admin d\'établissement ne peut pas accéder au Super Admin', async () => {
    expect((await A.admin.get('/api/super/stats')).status).toBe(403);
  });
  it('un collaborateur ne peut inviter que des étudiants', async () => {
    const r = await A.coach.post('/api/tenant/invitations', { invitations: [{ email: 'x@ecole-a.test', role: 'admin' }] });
    expect(r.status).toBe(403);
  });
  it('un collaborateur ne peut pas modifier la personnalisation', async () => {
    expect((await A.coach.patch('/api/tenant', { name: 'Nouveau nom' })).status).toBe(403);
  });
  it('un collaborateur ne voit pas les statistiques d\'un étudiant qu\'il ne suit pas', async () => {
    const rows = (await A.coach.get('/api/tenant/members?role=student')).body;
    const s1 = rows.find((r: any) => r.user_id === A.ids.s1);
    const s2 = rows.find((r: any) => r.user_id === A.ids.s2);
    expect(s1.can_view).toBe(true);
    expect(s2.can_view).toBe(false);
  });
  it('un admin ne peut pas activer la marque blanche hors offre', async () => {
    const r = await A.admin.patch('/api/tenant', { branding: { white_label: true } });
    expect(r.status).toBe(403);
  });
  it('le Super Admin voit tous les établissements', async () => {
    const sup = await superAgent();
    const list = (await sup.get('/api/super/tenants')).body.map((t: any) => t.slug);
    expect(list).toEqual(expect.arrayContaining(['ecole-a', 'ecole-b']));
  });
});

describe('isolation multi-établissements', () => {
  it('l\'admin A ne voit aucun membre de B', async () => {
    const emails = (await A.admin.get('/api/tenant/members')).body.map((m: any) => m.email);
    expect(emails.some((e: string) => e.endsWith('@ecole-b.test'))).toBe(false);
  });
  it('l\'admin A ne peut pas modifier un membre de B', async () => {
    const r = await A.admin.patch(`/api/tenant/members/${B.ids.s1}`, { status: 'disabled' });
    expect(r.status).toBe(404);
  });
  it('un utilisateur ne peut pas basculer vers un établissement dont il n\'est pas membre', async () => {
    const r = await A.admin.post('/api/auth/switch-tenant', { tenantId: B.id });
    expect(r.status).toBe(403);
  });
  it('RLS : le rôle applicatif sans contexte ne lit aucune donnée d\'établissement', async () => {
    const c = await appClient();
    const n = (await c.query('SELECT count(*)::int AS n FROM memberships')).rows[0].n;
    const u = (await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
    await c.end();
    expect(n).toBe(0); expect(u).toBe(0);
  });
  it('RLS : avec le contexte de A, la base refuse de lire les données de B même par requête directe', async () => {
    const c = await appClient();
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.user_id',$1,true), set_config('app.tenant_id',$2,true), set_config('app.role','admin',true)`, [A.ids.admin, A.id]);
    const rows = (await c.query('SELECT DISTINCT tenant_id FROM memberships')).rows.map((r) => r.tenant_id);
    const forged = await c.query('SELECT count(*)::int AS n FROM memberships WHERE tenant_id = $1', [B.id]);
    await c.query('ROLLBACK'); await c.end();
    expect(rows).toEqual([A.id]);
    expect(forged.rows[0].n).toBe(0);
  });
  it('RLS : un utilisateur ne peut pas s\'auto-promouvoir Super Admin', async () => {
    const c = await appClient();
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.user_id',$1,true), set_config('app.tenant_id',$2,true), set_config('app.role','student',true)`, [A.ids.s1, A.id]);
    await expect(c.query('UPDATE users SET is_super_admin = true WHERE id = $1', [A.ids.s1])).rejects.toThrow(/forbidden_column_update/);
    await c.query('ROLLBACK'); await c.end();
  });
  it('RLS : un admin ne peut pas changer sa propre formule commerciale', async () => {
    const c = await appClient();
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.user_id',$1,true), set_config('app.tenant_id',$2,true), set_config('app.role','admin',true)`, [A.ids.admin, A.id]);
    await expect(c.query(`UPDATE tenants SET quota_overrides = '{"max_students":99999}' WHERE id = $1`, [A.id])).rejects.toThrow(/forbidden_column_update/);
    await c.query('ROLLBACK'); await c.end();
  });
});

describe('quotas et cycle de vie', () => {
  it('le quota d\'étudiants Starter est appliqué', async () => {
    const sup = await superAgent();
    await sup.patch(`/api/super/tenants/${B.id}`, { quota_overrides: { max_students: 3 } });
    const r = await B.admin.post('/api/tenant/invitations', { invitations: [{ email: 'q1@ecole-b.test', role: 'student' }, { email: 'q2@ecole-b.test', role: 'student' }] });
    expect(r.status).toBe(429);
    await sup.patch(`/api/super/tenants/${B.id}`, { quota_overrides: {} });
  });
  it('un établissement suspendu perd l\'accès', async () => {
    const sup = await superAgent();
    await sup.patch(`/api/super/tenants/${B.id}`, { status: 'suspended' });
    expect((await B.admin.get('/api/tenant')).status).toBe(403);
    await sup.patch(`/api/super/tenants/${B.id}`, { status: 'active' });
    expect((await B.admin.get('/api/tenant')).status).toBe(200);
  });
  it('un membre désactivé perd l\'accès', async () => {
    await A.admin.patch(`/api/tenant/members/${A.ids.s2}`, { status: 'disabled' });
    expect((await A.s2.get('/api/auth/me')).body.role).toBe(null);
    await A.admin.patch(`/api/tenant/members/${A.ids.s2}`, { status: 'active' });
  });
  it('formulaire commercial public enregistré et visible du Super Admin uniquement', async () => {
    const r = await agent().post('/api/public/sales-requests', { kind: 'demo', organization: 'Institut Test', contact_name: 'Mme Test', email: 'contact@institut.test', message: 'Démo svp' });
    expect(r.status).toBe(201);
    const sup = await superAgent();
    const list = (await sup.get('/api/super/sales-requests')).body;
    expect(list.some((x: any) => x.organization === 'Institut Test')).toBe(true);
    expect((await A.admin.get('/api/super/sales-requests')).status).toBe(403);
  });
  it('le pot de miel bloque les robots', async () => {
    const r = await agent().post('/api/public/sales-requests', { kind: 'demo', organization: 'Bot', contact_name: 'Bot', email: 'b@b.test', website: 'spam' });
    expect(r.status).toBe(400);
  });
});

describe('verrouillage anti force brute', () => {
  it('verrouille le compte après 8 échecs', async () => {
    const a = agent();
    for (let i = 0; i < 8; i++) await a.post('/api/auth/login', { email: 's2@ecole-b.test', password: 'mauvais-mdp-xx' });
    const r = await a.post('/api/auth/login', { email: 's2@ecole-b.test', password: 'Password-123456' });
    expect(r.status).toBe(423);
  });
});

describe('durcissement base de données', () => {
  it('aucune fonction FoSyCo n\'est exécutable par un rôle sans droits (ex. API de données Supabase)', async () => {
    const c = new pg.Client({ connectionString: process.env.DATABASE_OWNER_URL });
    await c.connect();
    await c.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='probe_anon') THEN CREATE ROLE probe_anon NOLOGIN; END IF; END $$`);
    const exposed = (await c.query(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND has_function_privilege('probe_anon', p.oid, 'EXECUTE')
        AND p.proname NOT IN (SELECT e.extname FROM pg_extension e) AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')`)).rows.map((r) => r.proname);
    const tables = (await c.query(`SELECT count(*)::int AS n FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND has_table_privilege('probe_anon', c.oid, 'SELECT')`)).rows[0].n;
    await c.end();
    expect(exposed).toEqual([]);
    expect(tables).toBe(0);
  });
});
