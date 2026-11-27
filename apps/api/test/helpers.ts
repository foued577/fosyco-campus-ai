import request from 'supertest';
import { createApp } from '../src/app.js';

export const app = createApp();

/** Agent HTTP avec cookie de session et en-tête CSRF */
export function agent() {
  const a = request.agent(app);
  const wrap = {
    get: (u: string) => a.get(u),
    post: (u: string, body?: object) => a.post(u).set('x-fosyco-csrf', '1').send(body ?? {}),
    patch: (u: string, body?: object) => a.patch(u).set('x-fosyco-csrf', '1').send(body ?? {}),
    put: (u: string, body?: object) => a.put(u).set('x-fosyco-csrf', '1').send(body ?? {}),
    delete: (u: string, body?: object) => a.delete(u).set('x-fosyco-csrf', '1').send(body ?? {}),
    raw: a,
  };
  return wrap;
}
export type Agent = ReturnType<typeof agent>;

export async function login(email: string, password: string) {
  const a = agent();
  const r = await a.post('/api/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status} ${JSON.stringify(r.body)}`);
  return a;
}
export const superAgent = () => login('super@fosyco.test', 'SuperAdmin-Test-2026');

const tokenOf = (link: string) => link.split('/invite/')[1];

/** Crée un établissement complet : admin, collaborateur, 2 étudiants (l'un suivi par le collaborateur) */
export async function createTenant(slug: string, plan: 'starter' | 'professional' | 'enterprise' = 'professional') {
  const sup = await superAgent();
  const t = await sup.post('/api/super/tenants', { name: `École ${slug}`, slug, plan_code: plan, admin_email: `admin@${slug}.test` });
  if (t.status !== 201) throw new Error(JSON.stringify(t.body));
  const pw = 'Password-123456';
  const accept = async (link: string, name: string) => {
    const r = await agent().post(`/api/public/invitations/${tokenOf(link)}/accept`, { display_name: name, password: pw, accept_privacy: true });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  };
  await accept(t.body.admin_invite_link, `Admin ${slug}`);
  const admin = await login(`admin@${slug}.test`, pw);
  const inv = await admin.post('/api/tenant/invitations', { invitations: [{ email: `coach@${slug}.test`, role: 'collaborator' }, { email: `s2@${slug}.test`, role: 'student' }] });
  await accept(inv.body.results[0].link, `Coach ${slug}`);
  await accept(inv.body.results[1].link, `Étudiant2 ${slug}`);
  const coach = await login(`coach@${slug}.test`, pw);
  const inv2 = await coach.post('/api/tenant/invitations', { invitations: [{ email: `s1@${slug}.test`, role: 'student' }] });
  await accept(inv2.body.results[0].link, `Étudiant1 ${slug}`);
  const s1 = await login(`s1@${slug}.test`, pw);
  const s2 = await login(`s2@${slug}.test`, pw);
  const me = async (a: Agent) => (await a.get('/api/auth/me')).body;
  return { id: t.body.id as string, sup, admin, coach, s1, s2, ids: { s1: (await me(s1)).user.id, s2: (await me(s2)).user.id, coach: (await me(coach)).user.id, admin: (await me(admin)).user.id } };
}

/** Connexion SQL brute « comme l'application » : rôle fosyco_app direct ou endossé (mode pooler) */
export async function appClient() {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  if (process.env.DB_SET_ROLE) await c.query(`SET ROLE ${process.env.DB_SET_ROLE}`);
  return c;
}
