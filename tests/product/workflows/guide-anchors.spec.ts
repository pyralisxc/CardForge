import { expect, test, type Page } from '@playwright/test';
import { seedGuestScaleWorkspace, waitForSpatialMove } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// A Guide step with an anchor spotlights the real control on its own (data-guide-anchor), never blocks it, says
// where to go while the control is not on screen, and can be dismissed with Escape.
const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /^(?:(?:Quick Start|Go further|Organize|Community) · \d of \d|Learn)$/ });
// Opening the Set while following the Guide finishes Explore and moves straight on to Change a card: nothing to press.
/** Opens the Set the way the Guide says: the lit Open button on the Set. */
const openSetFromGuide = async (page: Page) => {
  await expect(page.locator('[data-guide-highlighted]')).toHaveAttribute('data-guide-anchor', 'set.open');
  await page.locator('[data-guide-highlighted]').click();
  await expect(page.locator('[data-desk-artifact-stage]')).toBeVisible();
  await waitForSpatialMove(page);
};
const expectChangeACard = async (panel: ReturnType<Page['locator']>) => {
  await expect(panel).toContainText('Change a card');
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
    await expect(panel).toContainText('Open a Set'); // a Set on the Desk already finished step 1
    await openSetFromGuide(page);
    await expectChangeACard(panel);

    // The spotlight appears by itself. No card is selected yet, so the first card of this Set is lit to start from.
    await expect(page.locator('[data-guide-highlighted]')).toHaveAttribute('data-guide-anchor', 'card.pick');
    await expect(panel).toContainText('Each card is one row of the deck. Select this one, or any card.');

    // Select a card (keyboard: the mouse click that opened the Set leaves the next pointer click unreliable in this helper):
    // the ring surrounds the real Edit button, a short cue sits beside it, and neither the cue nor the panel covers it.
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    const edit = page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true });
    await expect(page.locator('[data-guide-outline]')).toBeVisible();
    const cue = page.locator('[data-guide="cue"]');
    await expect(cue).toHaveAttribute('data-anchored', 'true');
    // The card being changed stays lit together with the control. Rings only: the page is never dimmed.
    await expect(page.locator('[data-guide-outline-extra]').first()).toBeVisible();
    await expect(page.locator('[data-guide-dim]')).toHaveCount(0);
    const [outline, button, card, bubble] = await Promise.all([page.locator('[data-guide-outline]').boundingBox(), edit.boundingBox(), panel.boundingBox(), cue.boundingBox()]);
    const covers = (box: typeof card) => Boolean(box && button && box.x < button.x + button.width && box.x + box.width > button.x && box.y < button.y + button.height && box.y + box.height > button.y);
    expect(outline && button && outline.x <= button.x && outline.y <= button.y
      && outline.x + outline.width >= button.x + button.width && outline.y + outline.height >= button.y + button.height,
    'spotlight surrounds the Edit button').toBeTruthy();
    expect(covers(bubble), 'the cue does not cover the spotlighted control').toBeFalsy();
    expect(covers(card), 'the panel does not cover the spotlighted control').toBeFalsy();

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
    await openSetFromGuide(page);
    await expectChangeACard(panel);
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = page.locator('[data-artifact-edit-workspace]');
    const inside = async (target: ReturnType<Page['locator']>) => {
      const [outline, box] = await Promise.all([page.locator('[data-guide-outline]').boundingBox(), target.boundingBox()]);
      return Boolean(outline && box && outline.x <= box.x && outline.y <= box.y && outline.x + outline.width >= box.x + box.width && outline.y + outline.height >= box.y + box.height);
    };
    await expect(panel).toContainText('Type your change, then save.');
    await expect.poll(() => inside(page.getByRole('complementary', { name: 'Artifact field inspector' }))).toBe(true);
    await editor.getByRole('button', { name: 'All fields', exact: true }).click();
    await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('My first card');
    await expect.poll(() => inside(editor.getByRole('button', { name: 'Save & Done', exact: true }))).toBe(true);
    journey.assertClean();
  });

  test('@golden opening a Set finishes Explore and the spotlight moves on by itself', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true }).getByRole('button', { name: 'Start Quick Start', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await panel.getByRole('button', { name: 'Skip', exact: true }).click(); // make a Set: not part of this check
    await page.getByRole('button', { name: 'Create your first Set', exact: true }).click();
    await page.getByRole('button', { name: 'Fresh Set', exact: true }).click();
    await page.getByRole('textbox', { name: 'Set name', exact: true }).fill('Look around');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    // One Done line, and the next step is already showing: no Next or Got it to press.
    await expect(panel).toContainText('Done: Open a Set');
    // A Fresh Set has no cards yet, so the step shows how to add some, and lights Generate.
    await expect(panel).toContainText('Add your first cards');
    await expect(page.locator('[data-guide-highlighted]')).toHaveAttribute('data-guide-anchor', 'generate.add');
    await expect(panel.getByRole('button', { name: /^(Next|Got it)$/ })).toHaveCount(0);
    journey.assertClean();
  });

  test('@golden the Export step follows you into Export and spotlights the button that makes the file', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await chip(page).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await openSetFromGuide(page); // completes Explore
    await expect(chip(page)).toHaveText(/Quick Start · 2 of 5/);
    await expectChangeACard(panel);
    await panel.getByRole('button', { name: 'Skip', exact: true }).dispatchEvent('click'); // change a card
    await expect(panel).toContainText("Change every card's look");
    await panel.getByRole('button', { name: 'Skip', exact: true }).dispatchEvent('click'); // change every card's look
    await expect(panel).toContainText('Export your Set');
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Export', exact: true }).click();
    await expect(panel).toContainText('Pick a file type, then press Export.');
    await expect(page.locator('[data-guide-outline]')).toBeVisible();
    journey.assertClean();
  });
});
