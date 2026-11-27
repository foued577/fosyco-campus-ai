import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';
import { PLANS, SCENARIOS, OFFICIAL_RESOURCES, PEDAGOGICAL_RESOURCES } from './catalog.js';
import { hashPassword } from '../auth/crypto.js';

/** Données de référence (idempotent). Exécuté avec le rôle propriétaire. */
export async function seedReference(ownerUrl = config.DATABASE_OWNER_URL, log = console.log) {
  const c = new pg.Client({ connectionString: ownerUrl, ssl: config.DB_SSL ? { rejectUnauthorized: false } : undefined });
  await c.connect();
  try {
    await c.query('BEGIN');
    for (const p of PLANS) {
      await c.query(
        `INSERT INTO plans (code, name, description, limits, features, sort_order) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (code) DO NOTHING`,
        [p.code, p.name, p.description, p.limits, p.features, p.sort_order],
      );
    }
    for (const s of SCENARIOS) {
      await c.query(
        `INSERT INTO scenarios (tenant_id, code, category, title, description, objectives, focus_topics, interviewer_guidance, default_level, max_questions)
         VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (code) WHERE tenant_id IS NULL DO UPDATE SET
           title = EXCLUDED.title, description = EXCLUDED.description, objectives = EXCLUDED.objectives,
           focus_topics = EXCLUDED.focus_topics, interviewer_guidance = EXCLUDED.interviewer_guidance, updated_at = now()`,
        [s.code, s.category, s.title, s.description, s.objectives, s.focus_topics, s.interviewer_guidance, s.default_level, s.max_questions],
      );
    }
    const { rowCount } = await c.query('SELECT 1 FROM resources WHERE tenant_id IS NULL LIMIT 1');
    if (!rowCount) {
      for (const r of OFFICIAL_RESOURCES)
        await c.query(`INSERT INTO resources (tenant_id, kind, title, url, body, country) VALUES (NULL,'official',$1,$2,$3,$4)`, [r.title, r.url, r.body, r.country]);
      for (const r of PEDAGOGICAL_RESOURCES)
        await c.query(`INSERT INTO resources (tenant_id, kind, title, body) VALUES (NULL,'pedagogical',$1,$2)`, [r.title, r.body]);
    }
    if (config.SUPER_ADMIN_EMAIL && config.SUPER_ADMIN_PASSWORD) {
      const h = await hashPassword(config.SUPER_ADMIN_PASSWORD);
      await c.query(
        `INSERT INTO users (email, password_hash, display_name, is_super_admin) VALUES ($1,$2,'FoSyCo Super Admin',true)
         ON CONFLICT (email) DO UPDATE SET is_super_admin = true, password_hash = EXCLUDED.password_hash, status = 'active', failed_logins = 0, locked_until = NULL`,
        [config.SUPER_ADMIN_EMAIL, h],
      );
      log(`✔ Super Admin : ${config.SUPER_ADMIN_EMAIL}`);
    }
    await c.query('COMMIT');
    log('✔ données de référence');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    await c.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seedReference().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}
