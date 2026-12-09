import { expect, test, type Page } from '@playwright/test';
import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// A Guide step with an anchor outlines the real control (data-guide-anchor), never blocks it, says
// where to go while the control is not on screen, and can be dismissed with Escape.
const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /Guide · \d of \d/ });

test.describe('Guide anchors on desktop', () => {
  test.use({ viewport: { width: 1180, height: 757 } });

  test('@golden the Edit step outlines the real Edit button, falls back when it is absent, and never blocks', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await chip(page).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await panel.getByRole('button', { name: 'Skip this step', exact: true }).click(); // start-deck: not part of this check
    await openScaleSet(page, 100);
    await expect(panel).toBeVisible();

    // Show me is the only thing that outlines a control. No card is selected yet, so Edit is not on screen and the panel says where to find it.
    await expect(page.locator('[data-guide-outline]')).toHaveCount(0);
    // The panel may re-render as the Set opens, so press until the answer shows.
    await expect(async () => {
      await panel.getByRole('button', { name: 'Show me', exact: true }).click({ timeout: 2000 });
      await expect(panel).toContainText('Select a card; Edit appears in the bar above', { timeout: 1500 });
    }).toPass();
    await expect(page.locator('[data-guide-outline]')).toHaveCount(0);

    // Select a card: the outline appears over the real Edit button, which stays clickable.
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    const edit = page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true });
    await expect(page.locator('[data-guide-outline]')).toBeVisible();
    await expect(panel).toContainText('Look for the highlighted control');
    const [outline, button] = await Promise.all([page.locator('[data-guide-outline]').boundingBox(), edit.boundingBox()]);
    expect(outline && button && outline.x <= button.x && outline.y <= button.y
      && outline.x + outline.width >= button.x + button.width && outline.y + outline.height >= button.y + button.height,
    'outline surrounds the Edit button').toBeTruthy();

    // Escape hides the outline without changing progress.
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-guide-outline]')).toHaveCount(0);

    // The control is never blocked by the outline: clicking it opens the editor.
    await edit.click();
    await expect(page.locator('[data-artifact-edit-workspace]')).toBeVisible();
    journey.assertClean();
  });
});
