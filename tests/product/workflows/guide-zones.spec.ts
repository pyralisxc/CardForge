import { expect, test, type Page } from '@playwright/test';
import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';

// The Guide chip lives in the shared bottom rail on every zone; Library and Profile open the
// checklist on the Desk.
const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /^(?:Quick Start · \d of 4|Learn)$/ });

test.describe('Guide chip in every zone', () => {
  test.use({ viewport: { width: 1180, height: 757 } });

  for (const [zone, linkName] of [['Library', 'Library'], ['Profile', 'Profile']] as const) {
    test(`@golden ${zone} shows the Guide chip and opens the checklist on the Desk`, async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Your desk is ready', { exact: true })).toBeVisible();
      await page.getByRole('link', { name: linkName, exact: true }).first().click();
      await expect(chip(page)).toBeVisible();
      await chip(page).click();
      await expect(page).toHaveURL(/\/account(\?|$)/);
      // Before the invitation is answered the Desk shows the welcome card; afterwards, the checklist.
      await expect(page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true })
        .or(page.getByRole('complementary', { name: 'CardForge Guide', exact: true }))).toBeVisible();
      await expect(page).not.toHaveURL(/guide=1/);
    });
  }
});
