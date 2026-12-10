import { devices, expect, test, type Page } from '@playwright/test';
import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { expectNoHorizontalOverflow, watchJourney } from './helpers/journeyGuards';

// The one Guide: invites people with an empty Desk, never blocks the Desk, minimizes to a
// bottom-rail chip, and is recoverable from that chip. Progress is per account scope.
const { defaultBrowserType: _ignored, ...iPhone13 } = devices['iPhone 13'];
const viewports = [
  { name: 'desktop', use: { viewport: { width: 1180, height: 757 } } },
  { name: 'iPhone 13', use: iPhone13 },
] as const;

const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /Guide · \d of 4/ });

for (const { name, use } of viewports) {
  test.describe(`Guide on ${name}`, () => {
    test.use(use);

    test('@golden empty Desk gets the invitation, the Guide minimizes to the rail chip and comes back', async ({ page }) => {
      const journey = watchJourney(page);
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });

      const welcome = page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true });
      await expect(page.getByText('Your desk is ready', { exact: true })).toBeVisible();
      await expect(welcome).toBeVisible();
      await expect(welcome).toContainText("No account needed");
      await expectNoHorizontalOverflow(page, 'Desk with Guide invitation');

      // The invitation never covers the primary action.
      const create = page.getByRole('button', { name: 'Create your first Set', exact: true });
      const [welcomeBox, createBox] = await Promise.all([welcome.boundingBox(), create.boundingBox()]);
      const overlaps = welcomeBox && createBox
        && createBox.x < welcomeBox.x + welcomeBox.width && createBox.x + createBox.width > welcomeBox.x
        && createBox.y < welcomeBox.y + welcomeBox.height && createBox.y + createBox.height > welcomeBox.y;
      expect(overlaps, 'invitation must not cover Create your first Set').toBeFalsy();

      // Opt in: panel opens with the checklist; minimize leaves the rail chip.
      await welcome.getByRole('button', { name: 'Start the Guide', exact: true }).click();
      const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Guide · 0 of 4');
      await panel.getByRole('button', { name: 'Skip', exact: true }).click();
      await panel.locator('details', { hasText: 'All steps' }).evaluate((element) => { (element as HTMLDetailsElement).open = true; });
      await expect(panel.getByRole('button', { name: 'Do it now', exact: true })).toBeVisible();
      await panel.getByRole('button', { name: 'Minimize the Guide', exact: true }).click();
      await expect(panel).toHaveCount(0);

      // Chip is in the bottom rail and reopens the panel; progress survives reload.
      await expect(chip(page)).toBeVisible();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Your desk is ready', { exact: true })).toBeVisible();
      await expect(welcome).toHaveCount(0);
      await chip(page).click();
      await expect(panel).toBeVisible();
      await panel.locator('details', { hasText: 'All steps' }).evaluate((element) => { (element as HTMLDetailsElement).open = true; });
      await expect(panel.getByRole('button', { name: 'Do it now', exact: true })).toBeVisible();
      journey.assertClean();
    });

    test('@golden declining the invitation keeps the Guide one tap away', async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      const welcome = page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true });
      await welcome.getByRole('button', { name: "I'll explore", exact: true }).click();
      await expect(welcome).toHaveCount(0);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(welcome).toHaveCount(0);
      await chip(page).click();
      await expect(page.getByRole('complementary', { name: 'CardForge Guide', exact: true })).toBeVisible();
    });

    test('@golden a half-finished Guide offers Resume after a reload, and Restart Guide begins again', async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      const welcome = page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true });
      await welcome.getByRole('button', { name: 'Start the Guide', exact: true }).click();
      const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
      await expect(panel).toContainText('Guide · 0 of 4');
      await page.reload({ waitUntil: 'domcontentloaded' });
      const resume = page.getByRole('complementary', { name: 'Resume the Guide', exact: true });
      await expect(resume).toContainText('Create your 52 card Set');
      await resume.getByRole('button', { name: 'Resume Guide', exact: true }).click();
      await expect(panel).toBeVisible();
      await expect(resume).toHaveCount(0);
      // Restart Guide is always in the panel, not tucked away.
      await panel.getByRole('button', { name: 'Restart Guide', exact: true }).click();
      await expect(panel).toContainText('Guide · 0 of 4');
    });

    test('@golden a Set already on the Desk finishes step 1 by itself', async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100);
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-environment-status-items]').getByRole('button', { name: 'Guide · 1 of 4' })).toBeVisible();
    });

    test('@golden people who already have work are not interrupted', async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100);
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(chip(page)).toBeVisible();
      await expect(page.getByRole('complementary', { name: 'Welcome to your Desk' })).toHaveCount(0);
      await expect(page.getByRole('complementary', { name: 'CardForge Guide' })).toHaveCount(0);
    });
  });
}
