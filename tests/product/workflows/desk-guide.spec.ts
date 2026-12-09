import { devices, expect, test } from '@playwright/test';
import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { expectNoHorizontalOverflow, watchJourney } from './helpers/journeyGuards';

// First-run guide on the Desk: shows for a new guest with no work, never blocks the Desk,
// dismisses per browser, and can be replayed from the toolbar.
const { defaultBrowserType: _ignored, ...iPhone13 } = devices['iPhone 13'];
const viewports = [
  { name: 'desktop', use: { viewport: { width: 1180, height: 757 } } },
  { name: 'iPhone 13', use: iPhone13 },
] as const;

for (const { name, use } of viewports) {
  test.describe(`Desk guide on ${name}`, () => {
    test.use(use);

    test('@golden new guest sees the guide, can still work, dismisses it, and replays it', async ({ page }) => {
      const journey = watchJourney(page);
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });

      const guide = page.getByRole('complementary', { name: 'Getting started with CardForge', exact: true });
      await expect(page.getByText('Your desk is ready', { exact: true })).toBeVisible();
      await expect(guide).toBeVisible();
      await expect(guide.getByRole('listitem')).toHaveCount(4);
      await expect(guide.getByRole('link', { name: 'More on how it works' })).toHaveAttribute('href', '/how-it-works');
      await expectNoHorizontalOverflow(page, 'Desk with guide');

      // The guide never covers the primary action.
      const create = page.getByRole('button', { name: 'Create your first Set', exact: true });
      const [guideBox, createBox] = await Promise.all([guide.boundingBox(), create.boundingBox()]);
      const overlaps = guideBox && createBox
        && createBox.x < guideBox.x + guideBox.width && createBox.x + createBox.width > guideBox.x
        && createBox.y < guideBox.y + guideBox.height && createBox.y + createBox.height > guideBox.y;
      expect(overlaps, 'guide must not cover Create your first Set').toBeFalsy();
      await create.click();
      await expect(page.getByRole('dialog', { name: 'Start a new Set', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');

      // Dismiss, stays dismissed after reload.
      await guide.getByRole('button', { name: 'Got it', exact: true }).click();
      await expect(guide).toHaveCount(0);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Your desk is ready', { exact: true })).toBeVisible();
      await expect(guide).toHaveCount(0);

      // Replay from the toolbar. On phones the toolbar sits in the same place; the button is always reachable.
      const toggle = page.getByRole('button', { name: 'Show the getting started guide', exact: true });
      await toggle.click();
      await expect(guide).toBeVisible();
      await guide.getByRole('button', { name: 'Close the guide', exact: true }).click();
      await expect(guide).toHaveCount(0);
      journey.assertClean();
    });

    test('@golden people who already have work are not interrupted', async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100);
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('button', { name: 'Show the getting started guide', exact: true })).toBeVisible();
      await expect(page.getByRole('complementary', { name: 'Getting started with CardForge' })).toHaveCount(0);
    });
  });
}
