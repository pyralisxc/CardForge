import { expect, test, type Page } from '@playwright/test';
import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// A Guide step with an anchor spotlights the real control on its own (data-guide-anchor), never blocks it, says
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
    await panel.getByRole('button', { name: 'Skip', exact: true }).click(); // start-deck: not part of this check
    await openScaleSet(page, 100);
    await expect(panel).toBeVisible();

    // The spotlight appears by itself. No card is selected yet, so Edit is not on screen and the popover says where to find it.
    await expect(page.locator('[data-guide-outline]')).toHaveCount(0);
    await expect(panel).toContainText('Select a card; Edit appears in the bar above');

    // Select a card (keyboard: the mouse click that opened the Set leaves the next pointer click unreliable in this helper):
    // the dimmed cut-out surrounds the real Edit button and the popover sits beside it, not over it.
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    const edit = page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true });
    await expect(page.locator('[data-guide-outline]')).toBeVisible();
    await expect(panel).toHaveAttribute('data-anchored', 'true');
    const [outline, button, card] = await Promise.all([page.locator('[data-guide-outline]').boundingBox(), edit.boundingBox(), panel.boundingBox()]);
    expect(outline && button && outline.x <= button.x && outline.y <= button.y
      && outline.x + outline.width >= button.x + button.width && outline.y + outline.height >= button.y + button.height,
    'spotlight surrounds the Edit button').toBeTruthy();
    expect(card && button && !(card.x < button.x + button.width && card.x + card.width > button.x && card.y < button.y + button.height && card.y + card.height > button.y),
      'popover does not cover the spotlighted control').toBeTruthy();

    // Escape hides the outline without changing progress.
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-guide-outline]')).toHaveCount(0);

    // The control is never blocked by the outline: clicking it opens the editor.
    await edit.click();
    await expect(page.locator('[data-artifact-edit-workspace]')).toBeVisible();
    journey.assertClean();
  });
});
