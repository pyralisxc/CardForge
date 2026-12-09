import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';

const READY_TIMEOUT = 120_000;

async function expectNoWcagViolations(page: Page) {
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const result = await (window as typeof window & { axe: { run: (options: unknown) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: string[] }> }> }> } }).axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    return result.violations.map((violation) => ({ id: violation.id, targets: violation.nodes.map((node) => node.target) }));
  });
  expect(violations).toEqual([]);
}

test.describe('account contribution surfaces', () => {
  test.describe.configure({ timeout: 180_000 });
  test.beforeEach(async ({ page }) => {
    const previewShareUrl = process.env.CARDFORGE_E2E_PREVIEW_SHARE_URL;
    if (previewShareUrl) {
      await page.goto(previewShareUrl, { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    }
  });

  test('translates retired pseudo-surfaces and Studio destination links', async ({ page }) => {
    await page.goto('/account?section=storage', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.getByRole('heading', { name: 'Locations & connections' })).toBeVisible();

    await page.goto('/account?section=billing', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.getByRole('heading', { name: 'Manage access, billing, and usage' })).toBeVisible();

    await page.goto('/studio', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();
    await expect(page.locator('[data-studio-ready]')).toHaveCount(0);
  });

  test('keeps contribution work inside the responsive Library environment', async ({ page }) => {
    await page.goto('/account?section=library&scope=pipeline', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });

    await expect(page.getByRole('navigation', { name: 'Library scopes' })).toBeVisible();
    await expect(page.getByText('Contributor', { exact: true })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('navigation', { name: 'CardForge zones' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Library scopes' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectNoWcagViolations(page);
  });

});
