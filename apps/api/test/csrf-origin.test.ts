/**
 * Connexion derrière le proxy Cloudflare Pages → Render : reproduit le 403 « csrf_origin »
 * observé en production (ALLOWED_ORIGINS mal renseigné) et vérifie que la protection reste stricte.
 */
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from './helpers.js';
import { loadConfig, parseAllowedOrigins, toOrigin } from '../src/config.js';

const SUPER = { email: 'super@fosyco.test', password: 'SuperAdmin-Test-2026' };
const PAGES = 'http://localhost:5173'; // PUBLIC_URL de l'environnement de test

/** Requête telle que la relaie la Pages Function : Host = l'API, Origin = le site public. */
const viaProxy = (origin: string | null, csrf = true) => {
  let r = request(app).post('/api/auth/login')
    .set('host', 'fosyco-api.onrender.com')
    .set('x-forwarded-host', 'fosyco-campus-ai.pages.dev')
    .set('x-forwarded-proto', 'https');
  if (csrf) r = r.set('x-fosyco-csrf', '1');
  if (origin !== null) r = r.set('origin', origin);
  return r.send(SUPER);
};

const prodEnv = (extra: Record<string, string>) => ({
  NODE_ENV: 'production', PUBLIC_URL: 'https://fosyco-campus-ai.pages.dev', AI_PROVIDER: 'none',
  DATABASE_URL: 'postgres://u:p@db.example/x', DATABASE_OWNER_URL: 'postgres://u:p@db.example/x',
  SUPER_ADMIN_EMAIL: 'a@b.test', SUPER_ADMIN_PASSWORD: 'motdepasse-long', ...extra,
});

describe('normalisation des origines', () => {
  it('normalise schéma, casse, « / » final et chemin', () => {
    expect(toOrigin('https://Fosyco-Campus-AI.pages.dev/')).toBe('https://fosyco-campus-ai.pages.dev');
    expect(toOrigin(' https://fosyco-campus-ai.pages.dev/login ')).toBe('https://fosyco-campus-ai.pages.dev');
    expect(toOrigin('https://site.test:443')).toBe('https://site.test');
    expect(toOrigin('http://localhost:5173')).toBe('http://localhost:5173');
  });
  it('refuse ce qui n\'est pas une origine http(s)', () => {
    for (const v of ['ALLOWED_ORIGINS', 'fosyco-campus-ai.pages.dev', 'null', 'javascript:alert(1)', 'file:///etc', '']) {
      expect(toOrigin(v)).toBeNull();
    }
  });
  it('inclut toujours l\'origine de PUBLIC_URL et signale les entrées invalides', () => {
    const r = parseAllowedOrigins('ALLOWED_ORIGINS, https://autre.test/', 'https://fosyco-campus-ai.pages.dev/');
    expect(r.origins).toEqual(['https://fosyco-campus-ai.pages.dev', 'https://autre.test']);
    expect(r.invalid).toEqual(['ALLOWED_ORIGINS']);
    expect(parseAllowedOrigins(undefined, 'https://x.pages.dev').origins).toEqual(['https://x.pages.dev']);
  });
});

describe('configuration de production', () => {
  it('refuse de démarrer si ALLOWED_ORIGINS contient le nom de la variable au lieu d\'une URL (bug observé)', () => {
    expect(() => loadConfig(prodEnv({ ALLOWED_ORIGINS: 'ALLOWED_ORIGINS' }))).toThrow(/ALLOWED_ORIGINS contient des valeurs/);
  });
  it('accepte une URL avec « / » final et autorise le domaine Pages', () => {
    const c = loadConfig(prodEnv({ ALLOWED_ORIGINS: 'https://fosyco-campus-ai.pages.dev/' }));
    expect(c.allowedOrigins).toEqual(['https://fosyco-campus-ai.pages.dev']);
  });
  it('ALLOWED_ORIGINS facultatif : PUBLIC_URL suffit', () => {
    expect(loadConfig(prodEnv({})).allowedOrigins).toEqual(['https://fosyco-campus-ai.pages.dev']);
  });
  it('PUBLIC_URL reste obligatoire en production', () => {
    const env = prodEnv({}) as Record<string, string | undefined>;
    delete env.PUBLIC_URL;
    expect(() => loadConfig(env)).toThrow(/PUBLIC_URL/);
  });
});

describe('connexion Super Admin à travers le proxy', () => {
  it('réussit avec l\'Origin du site public et pose un cookie de session sécurisé', async () => {
    const r = await viaProxy(PAGES);
    expect(r.status).toBe(200);
    const cookie = String(r.headers['set-cookie'] ?? '');
    expect(cookie).toMatch(/fsc_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });
  it('réussit avec une origine supplémentaire saisie avec majuscules et « / » final', async () => {
    expect((await viaProxy('https://preprod.fosyco.test')).status).toBe(200);
  });
  it('réussit sans en-tête Origin (navigateurs anciens) tant que l\'en-tête CSRF est présent', async () => {
    expect((await viaProxy(null)).status).toBe(200);
  });
  it('refuse sans en-tête CSRF, même depuis la bonne origine', async () => {
    const r = await viaProxy(PAGES, false);
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('csrf');
  });
  it('refuse une origine étrangère', async () => {
    const r = await viaProxy('https://evil.example');
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('csrf_origin');
  });
  it('refuse un sous-domaine imitant le site', async () => {
    expect((await viaProxy('https://fosyco-campus-ai.pages.dev.evil.example')).body.error).toBe('csrf_origin');
  });
  it('refuse Origin: null (iframe sandbox, redirections)', async () => {
    expect((await viaProxy('null')).body.error).toBe('csrf_origin');
  });
  it('ne fait pas confiance à X-Forwarded-Host pour valider l\'origine', async () => {
    const r = await request(app).post('/api/auth/login')
      .set('host', 'fosyco-api.onrender.com').set('x-forwarded-host', 'evil.example')
      .set('x-fosyco-csrf', '1').set('origin', 'https://evil.example').send(SUPER);
    expect(r.status).toBe(403);
  });
});
