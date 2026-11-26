import { defineConfig } from '@playwright/test';

/**
 * Tests de bout en bout. Prérequis : API (port 4000) et interface (port 5173) démarrées
 * sur une base de test, avec OLLAMA_URL pointant vers le faux serveur de test
 * (npx tsx apps/api/test/run-fake-ollama.ts 59998) — voir docs/VALIDATION.md.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    channel: process.env.E2E_CHANNEL || undefined,
    locale: 'fr-FR',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1360, height: 860 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, testMatch: /public\.spec/ },
  ],
});
