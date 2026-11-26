import { test, expect } from '@playwright/test';

test('site vitrine : sections, démo identifiée comme fictive, formulaire commercial', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(/données fictives|fictional data/).first()).toBeVisible();
  await expect(page.getByText(/non affilié à Campus France|not affiliated with Campus France/)).toBeVisible();
  await page.locator('#contact').scrollIntoViewIfNeeded();
  await page.locator('input[name=organization]').fill('Institut E2E');
  await page.locator('input[name=contact_name]').fill('Mme Test');
  await page.locator('input[name=email]').fill(`e2e-${Date.now()}@example.com`);
  await page.locator('#contact button[type=submit]').click();
  await expect(page.getByText(/Demande envoyée|Request sent/)).toBeVisible();
});

test('arabe : la page passe en RTL', async ({ page }) => {
  await page.goto('/');
  await page.locator('header select').selectOption('ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
});
