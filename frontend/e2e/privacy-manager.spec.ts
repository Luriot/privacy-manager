import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const OWNER_EMAIL = 'e2e-owner@example.com';
const OWNER_PASSWORD = 'correct horse battery';

async function signIn(page: Page) {
  await page.goto('/login');
  await page.locator('#email').waitFor();
  const needsSetup = (await page.locator('#display-name').count()) > 0;
  if (needsSetup) {
    await page.locator('#display-name').fill('E2E Owner');
    await page.locator('#email').fill(OWNER_EMAIL);
    await page.locator('#password').fill(OWNER_PASSWORD);
    await page.locator('#confirm').fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: 'Create workspace' }).click();
  } else {
    await page.locator('#email').fill(OWNER_EMAIL);
    await page.locator('#password').fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
  }
  await page.waitForURL((url) => url.pathname === '/');
}

async function openSection(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true }).click();
  await page.waitForLoadState('networkidle');
}

test.describe.serial('privacy manager browser flows', () => {
  test('creates a profile, imports an existing state and selects a phone carrier', async ({ page }) => {
    await signIn(page);
    await openSection(page, 'Profiles');

    await page.getByRole('button', { name: 'Add profile' }).click();
    await page.locator('#profile-name').fill('Browser Example');
    await page.locator('#profile-email').fill('browser@example.com');
    await page.locator('#profile-jurisdiction').selectOption('california');
    await page.locator('#profile-city').fill('Sampleville');
    await page.getByRole('dialog').getByRole('button', { name: 'Create profile' }).click();
    await expect(page.getByRole('heading', { name: 'Browser Example' })).toBeVisible();

    await page.getByRole('button', { name: 'Import state' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#import-state-file').setInputFiles(path.resolve(process.cwd(), 'e2e/fixtures/import-fixture.json'));
    await dialog.getByRole('button', { name: 'Import state' }).click();
    await expect(page.getByRole('heading', { name: 'Imported Example' })).toBeVisible();

    await openSection(page, 'Phone carriers');
    await page.locator('select[aria-label="Profile"]').selectOption({ label: 'Imported Example' });
    await page.getByRole('button', { name: 'This is my carrier' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Save carrier' }).click();
    await expect(page.getByText('is yours', { exact: false }).first()).toBeVisible();
    await expect(page.getByText('Yours', { exact: true }).first()).toBeVisible();
  });

  test('handles form problems and ID demands from imported requests', async ({ page }) => {
    await signIn(page);
    await page.goto('/requests');
    await page.locator('select[aria-label="Profile"]').selectOption({ label: 'Imported Example' });

    const first = page.locator('li.surface', { hasText: 'Accurate Append Inc.' }).first();
    await first.getByRole('button', { name: 'Show details' }).click();
    await expect(first.getByRole('button', { name: 'Check form' })).toBeVisible();
    await first.getByRole('button', { name: 'Form problem' }).click();
    const problemDialog = page.getByRole('dialog');
    await problemDialog.locator('#form-problem-reason').selectOption('broken');
    await problemDialog.getByRole('button', { name: 'Record form problem' }).click();
    await expect(page.getByText('Form problem recorded')).toBeVisible();

    const second = page.locator('li.surface', { hasText: 'Alumni US' }).first();
    await second.getByRole('button', { name: 'Show details' }).click();
    await second.getByRole('button', { name: 'Form demands ID' }).click();
    const idDialog = page.getByRole('dialog');
    await idDialog.getByRole('button', { name: 'Decline ID and continue' }).click();
    await expect(page.getByText('ID demand declined')).toBeVisible();
  });

  test('creates a campaign preview from the browser', async ({ page }) => {
    await signIn(page);
    await page.evaluate(async () => {
      const row = document.cookie.split('; ').find((item) => item.startsWith('pm_csrf='));
      const csrf = row ? decodeURIComponent(row.split('=')[1]) : '';
      const response = await fetch('/api/email-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          email_address: 'e2e-mail@example.com',
          display_name: 'E2E mailbox',
          'password': 'app-password-123',
          smtp_host: 'smtp.example.com',
          smtp_port: 587,
          smtp_security: 'starttls',
          imap_host: 'imap.example.com',
          imap_port: 993,
          imap_security: 'ssl',
        }),
      });
      if (!response.ok) throw new Error('email account setup failed: ' + response.status);
    });

    await page.goto('/campaigns/new');
    await page.locator('#campaign-profile').selectOption({ label: 'Browser Example' });
    await page.locator('#campaign-name').fill('E2E preview');
    await page.locator('main ul input[type="checkbox"]').first().check({ force: true });
    await page.getByRole('button', { name: 'Generate preview' }).click();
    await page.waitForURL(/\/campaigns\/\d+$/);
    await expect(page.getByRole('heading', { name: 'E2E preview' })).toBeVisible();
    await expect(page.getByText(/request/i).first()).toBeVisible();
  });
});
