import pg from 'pg';
export default async function setup() {
  await import('./env.ts');
  const owner = process.env.DATABASE_OWNER_URL!;
  const c = new pg.Client({ connectionString: owner });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION fosyco_owner; GRANT USAGE ON SCHEMA public TO fosyco_app;');
  await c.end();
  const { migrate } = await import('../src/db/migrate.ts');
  const { seedReference } = await import('../src/db/seed.ts');
  await migrate(owner, () => {});
  // Mode « pooler » : l'API se connecte avec le rôle propriétaire et endosse fosyco_app par transaction
  if (process.env.TEST_SET_ROLE) {
    const c2 = new pg.Client({ connectionString: owner }); await c2.connect();
    await c2.query('GRANT fosyco_app TO fosyco_owner').catch(() => { /* déjà membre (accordé par l\'administrateur) */ }); await c2.end();
  }
  await seedReference(owner, () => {});
}
