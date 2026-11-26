import { test, expect, type Page } from '@playwright/test';

const SUPER = { email: process.env.E2E_SUPER_EMAIL ?? 'foued@fosyco.local', password: process.env.E2E_SUPER_PASSWORD ?? 'FoSyCo-Dev-2026!' };
const id = Date.now().toString(36);
const slug = `e2e-${id}`;

async function login(page: Page, email: string, password: string) {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/app/);
}
async function acceptInvite(page: Page, link: string, name: string) {
  await page.context().clearCookies();
  await page.goto(link);
  await page.locator('input[name=display_name]').fill(name);
  await page.locator('input[name=password]').fill('Password-123456');
  await page.getByRole('checkbox').check();
  await page.locator('button[type=submit]').click();
  await page.waitForURL(/\/app$/);
}

test('parcours complet : établissement → invitations → profil → entretien → rapport → suivi', async ({ page }) => {
  // 1-3. FoSyCo crée l'espace client
  await login(page, SUPER.email, SUPER.password);
  await page.goto('/app/super/tenants');
  await page.getByRole('button', { name: 'Nouvel établissement' }).click();
  await page.locator('dialog input[name=name]').fill(`École ${id}`);
  await page.locator('dialog input[name=slug]').fill(slug);
  await page.locator('dialog input[name=admin_email]').fill(`admin@${slug}.test`);
  await page.locator('dialog button[type=submit]').click();
  const adminLink = await page.locator('dialog code').innerText();

  // 4-6. L'administrateur active son compte, invite un collaborateur et un étudiant
  await acceptInvite(page, adminLink, 'Admin E2E');
  await page.goto('/app/staff/members');
  await page.getByRole('button', { name: 'Inviter' }).click();
  await page.locator('dialog textarea').fill(`etudiant@${slug}.test`);
  await page.getByRole('button', { name: 'Envoyer les invitations' }).click();
  const studentLink = await page.locator('dialog code').first().innerText();

  // 7. L'étudiant crée son compte et son profil
  await acceptInvite(page, studentLink, 'Étudiant E2E');
  await page.goto('/app/profile');
  await page.getByLabel('Prénom').fill('Lina');
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByLabel('Dernier diplôme obtenu').fill('Licence en biologie');
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByLabel('Formation souhaitée').fill('Master en santé publique');
  await page.getByRole('button', { name: 'Suivant' }).click();
  await expect(page.getByText('Profil enregistré.')).toBeVisible();

  // 8-9. Simulation en mode texte
  await page.goto('/app/practice');
  await page.getByRole('button', { name: "Démarrer l'entretien" }).click();
  await page.waitForURL(/\/app\/sim\//);
  await expect(page.locator('main p[lang=fr]').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('#answer').fill("Je m'appelle Lina, j'ai une licence en biologie et je vise un master en santé publique.");
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.locator('#answer')).toBeEnabled({ timeout: 30_000 });
  await page.locator('#answer').fill('Je veux travailler sur la prévention des maladies dans mon pays après le master.');
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.locator('#answer')).toBeEnabled({ timeout: 30_000 });
  await page.locator('header').getByRole('button', { name: "Terminer l'entretien" }).click();
  await page.locator('dialog').getByRole('button', { name: 'Confirmer' }).click();

  // 11. Rapport
  await page.getByRole('link', { name: 'Voir mon rapport' }).click();
  await expect(page.getByText('Score global')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/ni une note officielle/).first()).toBeVisible();

  // 12. Progression enregistrée
  await page.goto('/app/progress');
  await expect(page.getByText('Évolution du score global')).toBeVisible();

  // 13. L'administrateur voit le résultat ; les statistiques reflètent l'activité réelle
  await login(page, `admin@${slug}.test`, 'Password-123456');
  await expect(page.getByText('Simulations', { exact: true }).first()).toBeVisible();
  await page.goto('/app/staff/members');
  await page.getByRole('link', { name: 'Étudiant E2E' }).click();
  await expect(page.getByText('Suivi de Étudiant E2E')).toBeVisible();

  // 14. Isolation : l'administrateur ne voit pas l'espace FoSyCo
  await page.goto('/app/super');
  await expect(page).not.toHaveURL(/\/app\/super/);
});
