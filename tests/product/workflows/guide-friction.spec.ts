import { expect, test, type Locator } from '@playwright/test';
import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// Friction budgets for the Guide's first steps on the 52-card deck. Every deliberate person action
// (click, key press, field fill) is counted; a step over budget fails, so repetition is fixed in
// product instead of being taught around. Budgets are ceilings, not targets: lower them when a
// step gets cheaper, and never raise one to make a regression pass.
class Interactions {
  count = 0;
  readonly log: string[] = [];
  async click(target: Locator, label: string, options?: Parameters<Locator['click']>[0]) { this.note(`click ${label}`); await target.click(options); }
  async press(target: Locator, key: string, label: string) { this.note(`press ${key} on ${label}`); await target.press(key); }
  async fill(target: Locator, value: string, label: string) { this.note(`fill ${label}`); await target.fill(value); }
  private note(entry: string) { this.count += 1; this.log.push(entry); }
  expectWithin(budget: number, step: string) {
    expect(this.count, `${step} took ${this.count} interactions (budget ${budget}): ${this.log.join(' > ')}`).toBeLessThanOrEqual(budget);
  }
}

const CARD_COUNT = 52;

test.describe('Guide friction budgets on desktop', () => {
  test.use({ viewport: { width: 1180, height: 757 } });

  test('@golden open a Set, change one card, change every card', async ({ page }) => {
    test.setTimeout(150_000);
    const journey = watchJourney(page);
    await seedGuestScaleWorkspace(page, 100, { cardLimit: CARD_COUNT, exportSample: true });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();

    // Step 2: open the Set.
    const open = new Interactions();
    const setButton = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await open.click(setButton, 'Set');
    await open.press(setButton, 'Enter', 'Set');
    await expect(page.locator('[data-desk-artifact-stage]')).toBeVisible();
    open.expectWithin(2, 'Open the Set');

    // Step 3: change one card. Cards on the fixture board overlap, so select by keyboard.
    const one = new Interactions();
    const card = page.locator('button[data-artifact-id="scale-card-1"]');
    await card.focus();
    await one.press(card, 'Enter', 'card 1');
    await one.click(page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }), 'Edit');
    const editor = page.locator('[data-artifact-edit-workspace]');
    await one.click(editor.getByRole('button', { name: 'All fields', exact: true }), 'All fields');
    await one.fill(editor.getByRole('textbox', { name: /Card title|Card name/i }).first(), 'My first card', 'title');
    await one.click(editor.getByRole('button', { name: 'Save & Done', exact: true }), 'Save & Done');
    await expect(page.locator('[data-desk-context-rail]')).toBeVisible();
    one.expectWithin(5, 'Change one card');

    // Step 3 at scale: reaching the same editor for every card must stay a few actions, not 52.
    const all = new Interactions();
    await all.click(page.getByRole('button', { name: 'Back to Set', exact: true }), 'Back to Set');
    await all.click(page.getByRole('button', { name: /Ordered Artifact navigator/ }), 'Cards list');
    await all.click(page.getByRole('button', { name: `Select all ${CARD_COUNT}`, exact: true }), 'Select all');
    await page.keyboard.press('Escape');
    await expect(page.getByText(`${CARD_COUNT} Artifacts selected`, { exact: true })).toBeVisible();
    await all.click(page.getByRole('button', { name: 'Edit selected', exact: true }), 'Edit selected');
    const group = page.getByRole('group', { name: `Edit ${CARD_COUNT} selected Artifacts` });
    await expect(group).toBeVisible();
    all.expectWithin(4, `Open the editor for ${CARD_COUNT} cards`);
    journey.assertClean();
  });
});
