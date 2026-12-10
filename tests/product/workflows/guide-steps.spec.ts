import { expect, test, type Page } from '@playwright/test';
import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// Guide steps complete only when the real action finishes: opening a Set, saving a card edit, and
// (through the notifyGuideStep event) saving a Template or adding generated cards. The event path is
// exercised here directly; the owners' call sites are covered by their own journeys.
const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /Guide · \d of 4/ });

test.describe('Guide steps 2-3 on desktop', () => {
  test.use({ viewport: { width: 1180, height: 757 } });

  test('@golden opening a Set and saving a card edit complete their Guide steps', async ({ page }) => {
    test.setTimeout(120_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2, exportSample: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await expect(chip(page)).toHaveText(/Guide · 0 of 4/);

    await openScaleSet(page, 100);
    await expect(chip(page)).toHaveText(/Guide · 1 of 4/);

    // Starting an edit is not enough; the step completes when the native save does.
    await page.locator('button[data-artifact-id="scale-card-1"]').focus();
    await page.keyboard.press('Enter');
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    const editor = page.locator('[data-artifact-edit-workspace]');
    await editor.getByRole('button', { name: 'All fields', exact: true }).click();
    await editor.getByRole('textbox', { name: /Card title|Card name/i }).first().fill('My first card');
    await expect(chip(page)).toHaveText(/Guide · 1 of 4/);
    await editor.getByRole('button', { name: 'Save & Done', exact: true }).click();
    await expect(chip(page)).toHaveText(/Guide · 2 of 4/);

    // The panel lists exactly the completed steps and survives reload.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(chip(page)).toHaveText(/Guide · 2 of 4/);
    await chip(page).click();
    const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });
    await panel.locator('details', { hasText: 'All steps' }).evaluate((element) => { (element as HTMLDetailsElement).open = true; });
    await expect(panel.getByRole('listitem').filter({ hasText: 'Explore your Set (done)' })).toHaveCount(1);
    await expect(panel.getByRole('listitem').filter({ hasText: 'Change a card (done)' })).toHaveCount(1);
    await expect(panel.getByRole('listitem').filter({ hasText: 'Create your 52 card Set (done)' })).toHaveCount(0);
    // Output reports through the same event; the Guide ticks and persists it, and ignores unknown ids and other guides' steps.
    await page.evaluate(() => {
      for (const detail of ['output', 'not-a-step']) window.dispatchEvent(new CustomEvent('cardforge:guide-step', { detail }));
    });
    await expect(chip(page)).toHaveText(/Guide · 3 of 4/);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(chip(page)).toHaveText(/Guide · 3 of 4/);
    journey.assertClean();
  });
});
