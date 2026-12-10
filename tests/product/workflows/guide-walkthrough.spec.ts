import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { buildCardForgeProjectSnapshot, encodeCardForgeProjectPackage } from '@/features/project/lib/projectPackageCodec';
import { createProjectScaleFixture } from '../../fixtures/projectScale';
import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// A new guest follows the Quick Guide from an empty Desk to an exported Set using only the spotlight:
// at every moment exactly the next control to press is lit, and pressing it moves the Guide on.
// No step may leave the person with nothing lit. The starter catalog is stubbed with a 52 card Set.
const { defaultBrowserType: _ignored, ...iPhone13 } = devices['iPhone 13'];
const viewports = [
  { name: 'desktop', use: { viewport: { width: 1180, height: 757 } } },
  { name: 'iPhone 13', use: iPhone13 },
] as const;

const STARTER_URL = '/e2e-starter/standard-52.cardforge';
const starterPackage = async () => {
  const document = createProjectScaleFixture(100);
  document.version = 2;
  document.storedCards = document.storedCards.slice(0, 52);
  // Like the real deck, each card shows its title, so Change a card has a title to change.
  for (const template of document.userTemplates ?? []) template.freeformCanvas?.elements.push({
    id: `${template.id}-title`, name: 'Card title', type: 'text', x: 25, y: 550, width: 580, height: 100, zIndex: 2,
    content: '{{cardName}}', fontSizePx: 40, fontFamily: 'font-cinzel', textColor: '#234567',
  });
  return Buffer.from(await encodeCardForgeProjectPackage(await buildCardForgeProjectSnapshot({ document, name: 'Standard 52 Card Deck' })));
};

const lit = (page: Page) => page.locator('[data-guide-highlighted]');
/** Press the lit control the way a keyboard user would; pointer clicks on the Set board are unreliable in this harness. */
const pressLit = async (page: Page, target: string | RegExp) => {
  await expect(lit(page)).toHaveAttribute('data-guide-anchor', target);
  await lit(page).focus();
  await page.keyboard.press('Enter');
};
const panelButton = (panel: Locator, name: string) => panel.getByRole('button', { name, exact: true }).dispatchEvent('click');

for (const { name, use } of viewports) {
  test.describe(`Quick Guide walk-through on ${name}`, () => {
    test.use(use);

    test('@golden a guest finishes the Quick Guide by following the spotlight alone', async ({ page }) => {
      test.setTimeout(180_000);
      const journey = watchJourney(page);
      const body = await starterPackage();
      await page.route('**/api/catalog', (route) => route.fulfill({ json: { sets: { items: [{
        id: 'starter-52', name: 'Standard 52 Card Deck', packageUrl: STARTER_URL, previewUrl: null, access: 'free', source: 'official',
        fileSizeBytes: body.length, revision: 1, description: 'A standard 52 card deck', specialtyTags: [], useCaseTags: [],
      }] } } }));
      await page.route(`**${STARTER_URL}`, (route) => route.fulfill({ body, contentType: 'application/octet-stream' }));
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });

      await page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true }).getByRole('button', { name: 'Start the Guide', exact: true }).click();
      const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });

      // 1. Create your 52 card Set: New Set, then the 52 card starter.
      await expect(panel).toContainText('Create your 52 card Set');
      await pressLit(page, 'set.new');
      await pressLit(page, 'set.starter');
      await expect(lit(page)).toContainText('52');

      // 2. Explore your Set: the new Set opens by itself, which finishes Explore; two look-only beats follow.
      await expect(panel).toContainText('Your 52 cards');
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'set.cards');
      await panelButton(panel, 'Next');
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'set.bar');
      await panelButton(panel, 'Got it');

      // 3. Change a card: a card of this Set is lit, then Edit, then the fields, then Save & Done.
      await expect(panel).toContainText('Change a card');
      await pressLit(page, 'card.pick');
      await pressLit(page, 'card.edit');
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'edit.fields');
      const editor = page.locator('[data-artifact-edit-workspace]');
      // Edit opens on the card's title with the cursor in it: the person just types.
      await expect(editor.getByRole('textbox', { name: /Card title|Card name/i }).first()).toBeFocused();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type('My first card');
      await pressLit(page, 'edit.save');
      await expect(panel).toContainText('Done: Change a card');

      // 4. Export your Set: back to the Set if a card is still in focus, then Output (inside More Set actions on a phone), then download.
      await expect(panel).toContainText('Export your Set');
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', /set\.back|set\.more|output\.open/);
      if (await lit(page).getAttribute('data-guide-anchor') === 'set.back') await pressLit(page, 'set.back');
      if (await lit(page).getAttribute('data-guide-anchor') === 'set.more') await pressLit(page, 'set.more');
      await pressLit(page, 'output.open');
      await expect(page.locator('[data-environment-status-items]').getByRole('button', { name: /Guide · 3 of 4/ })).toBeVisible();
      // The file type stays lit beside the button. The default PDF opens the browser's print dialog, which counts as exporting.
      await expect(page.locator('[data-guide-outline-extra]').first()).toBeVisible();
      await page.evaluate(() => { window.print = () => undefined; });
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'output.export');
      await lit(page).getByRole('button', { name: /Print or save PDF|Download/ }).click();
      await expect(page.locator('[data-environment-status-items]').getByRole('button', { name: /Guide · 4 of 4/ })).toBeVisible();
      await expect(panel).toContainText('You finished Quick Guide');
      await expect(panel.getByRole('group', { name: 'Other guides' }).getByRole('button', { name: 'Go further with your Set', exact: true })).toBeVisible();
      journey.assertClean();
    });
  });
}
