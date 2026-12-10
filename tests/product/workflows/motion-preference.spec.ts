import { expect, test } from '@playwright/test';

test('@golden Motion preference drives one workspace switch and survives reload', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/account?section=profile', { waitUntil: 'domcontentloaded' });
  const motion = page.getByLabel('Motion', { exact: true });
  await expect(motion).toBeEnabled();
  await expect(page.locator('html')).toHaveAttribute('data-cf-motion', 'cinematic');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-cf-motion', 'reduced');

  await motion.selectOption('snappy');
  await expect(page.locator('html')).toHaveAttribute('data-cf-motion', 'snappy');
  await expect(page.getByText('The same zooms, quicker.')).toBeVisible();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Motion', { exact: true })).toHaveValue('snappy');
  await expect(page.locator('html')).toHaveAttribute('data-cf-motion', 'snappy');

  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('html')).toHaveAttribute('data-cf-motion', 'snappy');
  const zoomIn = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--cf-motion-zoom-in').trim());
  expect(['280ms', '.28s', '0.28s']).toContain(zoomIn);
});
