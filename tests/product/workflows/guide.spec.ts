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

// On a phone the Guide folds to one line when it would cover the lit control: open it before pressing its buttons.
const unfold = async (panel: ReturnType<Page['locator']>) => {
  const folded = panel.locator('button[aria-expanded="false"]');
  if (await folded.isVisible()) await folded.dispatchEvent('click');
};

const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /^(?:Quick Start · \d of 5|Learn)$/ });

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
      await welcome.getByRole('button', { name: 'Start Quick Start', exact: true }).click();
      const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Quick Start · 0 of 5');
      await unfold(panel);
      await panel.getByRole('button', { name: 'Skip', exact: true }).click();
      await expect(panel).toContainText('Open a Set');
      await unfold(panel);
      await panel.getByRole('button', { name: 'Learn', exact: true }).click();
      await expect(panel.getByRole('button', { name: 'Make a Set (skipped)' })).toBeVisible();
      await panel.getByRole('button', { name: 'Minimize the Guide', exact: true }).click();
      await expect(panel).toHaveCount(0);

      // Minimized stays minimized after a reload; the chip in the bottom rail reopens it.
      await expect(chip(page)).toBeVisible();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Your desk is ready', { exact: true })).toBeVisible();
      await expect(welcome).toHaveCount(0);
      await expect(panel).toHaveCount(0);
      await chip(page).click();
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Open a Set');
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

    test('@golden a returning person finds the Guide open on their step, and Restart Guide begins again', async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      const welcome = page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true });
      await welcome.getByRole('button', { name: 'Start Quick Start', exact: true }).click();
      const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
      await panel.getByRole('button', { name: 'Skip', exact: true }).click();
      await expect(panel).toContainText('Open a Set');
      // Coming back (reload, new tab, signing in again) resumes where they were, with nothing to press first.
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Open a Set');
      await expect(welcome).toHaveCount(0);
      await panel.getByRole('button', { name: 'Learn', exact: true }).click();
      await panel.getByRole('button', { name: 'Restart Guide', exact: true }).click();
      await expect(panel).toContainText('Quick Start · 0 of 5');
      await expect(panel).toContainText('Make a Set');
      await expect(panel.getByRole('button', { name: 'Skip', exact: true })).toBeVisible();
    });

    test('@golden choosing any step, done or not, takes you there and lights its control', async ({ page }) => {
      test.setTimeout(90_000);
      const journey = watchJourney(page);
      await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(chip(page)).toHaveText(/Quick Start · 1 of 5/);
      await chip(page).click();
      const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
      // Opens on the first unfinished step and lights the Set to open.
      await expect(panel).toContainText('Open a Set');
      await expect(page.locator('[data-guide-highlighted]')).toHaveAttribute('data-guide-anchor', 'set.open');
      await expect(panel).toContainText('Press Open on a Set.');
      // The card never sits over the status row or a phone's bottom bar, so its buttons and the chips stay reachable.
      await expect.poll(async () => {
        const [card, status] = await Promise.all([panel.boundingBox(), page.locator('[data-environment-status-items]').boundingBox()]);
        return Boolean(card && status && card.y + card.height <= status.y + 1);
      }).toBe(true);

      // A step that happens inside a Set opens the Set.
      await unfold(panel);
      await panel.getByRole('button', { name: 'Learn', exact: true }).click();
      await panel.getByRole('button', { name: 'Change a card', exact: true }).dispatchEvent('click');
      await expect(page.locator('[data-desk-context-rail]')).toBeVisible();
      await expect(panel).toContainText('Change a card');
      await expect(chip(page)).toHaveText(/Quick Start · 2 of 5/);

      // A finished step can be replayed: it goes back to the Desk and lights the control again.
      await unfold(panel);
      await panel.getByRole('button', { name: 'Learn', exact: true }).dispatchEvent('click');
      await panel.getByRole('button', { name: 'Make a Set (done)' }).dispatchEvent('click');
      await expect(page.locator('[data-desk-context-rail]')).toHaveCount(0);
      await expect(panel).toContainText('Done');
      await expect(page.locator('[data-guide-highlighted]')).toHaveAttribute('data-guide-anchor', /set\.(new|starter)/);
      // Continue leaves the replay for the first unfinished step.
      await unfold(panel);
      await panel.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(panel).toContainText('Change a card');
      journey.assertClean();
    });

    test('@golden a Set already on the Desk finishes step 1 by itself', async ({ page }) => {
      await seedGuestScaleWorkspace(page, 100);
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-environment-status-items]').getByRole('button', { name: 'Quick Start · 1 of 5' })).toBeVisible();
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
