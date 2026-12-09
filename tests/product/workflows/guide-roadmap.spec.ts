import { expect, test, type Page } from '@playwright/test';

// The Roadmap has no bottom rail. A real vote or suggestion there announces the `roadmap` step
// through the Guide event bridge, and the Guide on the Desk reflects it.
const chip = (page: Page, count: number) => page.locator('[data-environment-status-items]').getByRole('button', { name: `Guide · ${count} of 9` });

test('@golden a roadmap step announced on the Roadmap shows on the Desk Guide', async ({ page }) => {
  await page.goto('/roadmap', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Give the recorder time to read its record before the event arrives.
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('cardforge:guide-step', { detail: 'roadmap' })));
  await page.waitForTimeout(500);
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(chip(page, 1)).toBeVisible();
});
