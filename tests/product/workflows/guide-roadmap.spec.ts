import { expect, test, type Page } from '@playwright/test';

// The Roadmap has no bottom rail. A real vote or suggestion there announces its Guide step through
// the Guide event bridge, and the Developer guide on the Desk reflects it.
const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /Guide · \d of \d/ });

test('@golden a roadmap step announced on the Roadmap shows in the Developer guide on the Desk', async ({ page }) => {
  await page.goto('/roadmap', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Give the recorder time to read its record before the event arrives.
  await page.waitForTimeout(1000);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('cardforge:guide-step', { detail: 'roadmap-vote' })));
  await page.waitForTimeout(500);
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  // A fresh empty Desk shows the invitation first; starting it opens the checklist.
  await page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true }).getByRole('button', { name: 'Start the Guide', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
  await expect(panel).toBeVisible();
  await panel.locator('details', { hasText: 'All steps' }).evaluate((element) => { (element as HTMLDetailsElement).open = true; });
  await panel.getByRole('button', { name: 'Talk with the developers', exact: true }).click();
  await expect(panel).toContainText('Guide · 1 of 3');
  await expect(panel.getByRole('listitem').filter({ hasText: 'Vote on what comes next (done)' })).toHaveCount(1);
  // The step offers a way to the Roadmap, the place where the action happens.
  await panel.locator('details', { hasText: 'All steps' }).evaluate((element) => { (element as HTMLDetailsElement).open = true; });
  await panel.getByRole('button', { name: 'Talk with the developers', exact: true }).click();
  await panel.getByRole('button', { name: 'Skip', exact: true }).click(); // Heart comes first in this guide and is not part of this check
  await expect(panel.getByRole('link', { name: 'Open the Roadmap', exact: true })).toHaveAttribute('href', '/roadmap');
  // The chip follows the guide that is showing, and the choice survives reload.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(chip(page)).toHaveText(/Guide · 1 of 3/);
});
