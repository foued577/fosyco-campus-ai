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
  await seedReference(owner, () => {});
}
