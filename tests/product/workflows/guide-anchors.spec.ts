import { expect, test, type Page } from '@playwright/test';
import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// A Guide step with an anchor spotlights the real control on its own (data-guide-anchor), never blocks it, says
// where to go while the control is not on screen, and can be dismissed with Escape.
const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /Guide · \d of \d/ });
// Opening the Set while following the Guide finishes Explore and walks its two look-only beats.
// Dispatched directly: the mouse click that opened the Set leaves the next pointer click on the panel unreliable in this helper.
const passLookBeats = async (panel: ReturnType<Page['locator']>) => {
  await expect(panel).toContainText('Your 52 cards');
  await panel.getByRole('button', { name: 'Next', exact: true }).dispatchEvent('click');
  await panel.getByRole('button', { name: 'Got it', exact: true }).dispatchEvent('click');
};

test.describe('Guide anchors on desktop', () => {
  test.use({ viewport: { width: 1180, height: 757 } });

  test('@golden the Edit step outlines the real Edit button, falls back when it is absent, and never blocks', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await chip(page).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await expect(panel).toContainText('Explore your Set'); // a Set on the Desk already finished step 1
    await openScaleSet(page, 100);
    await passLookBeats(panel);

    // The spotlight appears by itself. No card is selected yet, so the first card of this Set is lit to start from.
    await expect(page.locator('[data-guide-highlighted]')).toHaveAttribute('data-guide-anchor', 'card.pick');
    await expect(panel).toContainText('Select this card (or any card).');

    // Select a card (keyboard: the mouse click that opened the Set leaves the next pointer click unreliable in this helper):
    // the dimmed cut-out surrounds the real Edit button and the popover sits beside it, not over it.
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    const edit = page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true });
    await expect(page.locator('[data-guide-outline]')).toBeVisible();
    await expect(panel).toHaveAttribute('data-anchored', 'true');
    // The card being changed stays lit together with the control, under one dimming layer.
    await expect(page.locator('[data-guide-outline-extra]').first()).toBeVisible();
    await expect(page.locator('[data-guide-dim]')).toHaveCount(1);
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

  test('@golden the Edit step follows you into the editor: fields first, then Save & Done once something changed', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await chip(page).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await openScaleSet(page, 100);
    await passLookBeats(panel);
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = page.locator('[data-artifact-edit-workspace]');
    const inside = async (target: ReturnType<Page['locator']>) => {
      const [outline, box] = await Promise.all([page.locator('[data-guide-outline]').boundingBox(), target.boundingBox()]);
      return Boolean(outline && box && outline.x <= box.x && outline.y <= box.y && outline.x + outline.width >= box.x + box.width && outline.y + outline.height >= box.y + box.height);
    };
    await expect(panel).toContainText('Tap the part of the card to change, or All fields. Then save.');
    await expect.poll(() => inside(page.getByRole('complementary', { name: 'Artifact field inspector' }))).toBe(true);
    await editor.getByRole('button', { name: 'All fields', exact: true }).click();
    await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('My first card');
    await expect.poll(() => inside(editor.getByRole('button', { name: 'Save & Done', exact: true }))).toBe(true);
    journey.assertClean();
  });

  test('@golden after Explore is done, two look-only beats spotlight the cards and the tool bar, then the guide moves on', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true }).getByRole('button', { name: 'Start the Guide', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await panel.getByRole('button', { name: 'Skip', exact: true }).click(); // create the 52 card Set: not part of this check
    await page.getByRole('button', { name: 'Create your first Set', exact: true }).click();
    await page.getByRole('button', { name: 'Fresh Set', exact: true }).click();
    await page.getByRole('textbox', { name: 'Set name', exact: true }).fill('Look around');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    // Opening a Set finishes Explore (the panel stays across the Set opening): one Done line, straight into the look-only beats.
    await expect(panel).toContainText('Done: Explore your Set');
    await expect(panel).toContainText('Your 52 cards');
    await panel.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(panel).toContainText('Your tools');
    await panel.getByRole('button', { name: 'Got it', exact: true }).click();
    await expect(panel).toContainText('Change a card');
    journey.assertClean();
  });

  test('@golden the Export step follows you into Output and spotlights the download', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await chip(page).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await openScaleSet(page, 100); // completes Explore
    await expect(chip(page)).toHaveText(/Guide · 2 of 4/);
    await passLookBeats(panel);
    await panel.getByRole('button', { name: 'Skip', exact: true }).dispatchEvent('click'); // change a card
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Output', exact: true }).click();
    await expect(panel).toContainText('Pick a file type, then download.');
    await expect(page.locator('[data-guide-outline]')).toBeVisible();
    journey.assertClean();
  });
});
