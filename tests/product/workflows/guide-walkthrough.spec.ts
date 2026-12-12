import { devices, expect, test, type Page } from '@playwright/test';
import { buildCardForgeProjectSnapshot, encodeCardForgeProjectPackage } from '@/features/project/lib/projectPackageCodec';
import { createProjectScaleFixture } from '../../fixtures/projectScale';
import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { watchJourney } from './helpers/journeyGuards';

// A new guest follows the Quick Start from an empty Desk to an exported Set using the spotlight:
// at every moment exactly the next control to press is lit, and pressing it moves the Guide on by itself.
// No step may leave the person with nothing lit, and nothing but the lit control is ever pressed. On a phone
// every press is a tap. Halfway through the person leaves (reload, and later the Desk plus a reload) and the
// Guide must pick up at the same step. The starter catalog is stubbed with a 52 card Set.
const { defaultBrowserType: _ignored, ...iPhone13 } = devices['iPhone 13'];
const viewports = [
  { name: 'desktop', touch: false, use: { viewport: { width: 1180, height: 757 } } },
  { name: 'iPhone 13', touch: true, use: iPhone13 },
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
const chip = (page: Page) => page.locator('[data-environment-status-items]').getByRole('button', { name: /^(?:Quick Start · \d of 5|Learn)$/ });

for (const { name, touch, use } of viewports) {
  test.describe(`Quick Start walk-through on ${name}`, () => {
    test.use(use);

    test('@golden a guest finishes the Quick Start by following the spotlight alone, and picks up where they left off', async ({ page }) => {
      test.setTimeout(240_000);
      const journey = watchJourney(page);
      const body = await starterPackage();
      await page.route('**/api/catalog', (route) => route.fulfill({ json: { sets: { items: [{
        id: 'starter-52', name: 'Standard 52 Card Deck', packageUrl: STARTER_URL, previewUrl: null, access: 'free', source: 'official',
        fileSizeBytes: body.length, revision: 1, description: 'A standard 52 card deck', specialtyTags: [], useCaseTags: [],
      }] } } }));
      await page.route(`**${STARTER_URL}`, (route) => route.fulfill({ body, contentType: 'application/octet-stream' }));
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      const panel = page.getByRole('complementary', { name: 'CardForge Guide', exact: true });

      /** Press the lit control: a tap on a phone, a click on desktop. */
      const pressLit = async (target: string | RegExp) => {
        await expect(lit(page)).toHaveAttribute('data-guide-anchor', target);
        await expect(panel.getByRole('button', { name: /^(Next|Got it)$/ })).toHaveCount(0);
        // A Set opening or closing animates for a moment; like a person, wait for it to land before the next press.
        await expect(page.locator('html[data-cf-spatial]')).toHaveCount(0);
        if (touch) {
          // A finger lands where the control is drawn: it must be on screen, not merely somewhere in the page.
          const box = await lit(page).boundingBox();
          const view = page.viewportSize()!;
          expect(box && box.width > 0 && box.x + box.width / 2 > 0 && box.x + box.width / 2 < view.width && box.y + box.height / 2 > 0 && box.y + box.height / 2 < view.height,
            `${target} is on screen (${JSON.stringify(box)})`).toBeTruthy();
          await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
          return;
        }
        // Desktop presses with the mouse too, except a card on the Set board, where pointer clicks are unreliable in this harness.
        if (target !== 'card.pick') { await lit(page).click(); return; }
        await lit(page).focus();
        await page.keyboard.press('Enter');
      };
      /** Follow the spotlight until it reaches one of the given controls. A stand-in (the Set's Open button) says why it is lit. */
      const followTo = async (targets: RegExp) => {
        for (let hops = 0; hops < 4; hops += 1) {
          await expect(lit(page)).toBeVisible();
          const anchor = await lit(page).getAttribute('data-guide-anchor') ?? '';
          if (targets.test(anchor)) return;
          if (anchor === 'set.open') await expect(panel).toContainText(/Open a Set first|Press Open on a Set/);
          await pressLit(anchor);
          await expect(lit(page)).not.toHaveAttribute('data-guide-anchor', anchor, { timeout: 5_000 });
        }
        throw new Error(`The spotlight never reached ${targets}`);
      };

      await page.getByRole('complementary', { name: 'Welcome to your Desk', exact: true }).getByRole('button', { name: 'Start Quick Start', exact: true })[touch ? 'tap' : 'click']();

      // 1. Make a Set: New Set, then a starter (the blank Set is lit beside it).
      await expect(panel).toContainText('Make a Set');
      await pressLit('set.new');
      await pressLit('set.starter');

      // 2. Open a Set: the new Set opens by itself, which finishes this step. The spotlight moves straight on.
      await expect(panel).toContainText('Done: Open a Set');
      await expect(panel).toContainText('Change a card');
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'card.pick');
      await expect(chip(page)).toHaveText(/Quick Start · 2 of 5/);

      // Leave mid-guide and come back: the Guide reopens on the same step and lights the way back in.
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
      await expect(panel).toContainText('Change a card');
      await followTo(/^card\.pick$/);

      // 3. Change a card: a card of this Set, then Edit, then type (the title is ready), then Save & Done.
      await expect(panel).toContainText('Each card is one row of the deck.');
      // On a phone 52 cards are small: a tap on crowded cards first zooms in, and the same card stays lit for the next tap.
      for (let taps = 0; taps < 3 && await lit(page).getAttribute('data-guide-anchor') === 'card.pick'; taps += 1) {
        await pressLit('card.pick');
        await expect(lit(page)).not.toHaveAttribute('data-guide-anchor', 'card.pick', { timeout: 2_000 }).catch(() => {});
      }
      await expect(panel).toContainText('Your tools live in this bar. Press Edit.');
      await pressLit('card.edit');
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'edit.fields');
      const editor = page.locator('[data-artifact-edit-workspace]');
      await expect(editor.getByRole('textbox', { name: /Card title|Card name/i }).first()).toBeFocused();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type('My first card');
      await pressLit('edit.save');
      await expect(panel).toContainText('Done: Change a card');
      await expect(chip(page)).toHaveText(/Quick Start · 3 of 5/);

      // Leave for the Desk and reload: changing every card's look is next, and the Set's Open button is lit to get back.
      await page.getByRole('button', { name: /^(Return to Desk|Back to Desk)$/ }).first()[touch ? 'tap' : 'click']();
      await expect(page).not.toHaveURL(/[?&]focus=/);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
      await expect(panel).toContainText("Change every card's look");
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'set.open');
      await expect(panel).toContainText('Open a Set first.');

      // 4. Change every card's look happens in Design, which has its own journeys: skip it here. Export is next.
      // On a phone the card may be folded to one line beside the lit control: open it first.
      const folded = panel.locator('button[aria-expanded="false"]');
      if (await folded.isVisible()) await folded[touch ? 'tap' : 'click']();
      await panel.getByRole('button', { name: 'Skip', exact: true })[touch ? 'tap' : 'click']();
      await expect(panel).toContainText('Export your Set');
      await expect(lit(page)).toHaveAttribute('data-guide-anchor', 'set.open');

      // 5. Export your Set: into the Set, Export (inside More Set actions on a phone), then the button that makes the file.
      await followTo(/^output\.export$/);
      await expect(page.locator('[data-guide-outline-extra]').first()).toBeVisible();
      // The default PDF opens the browser's print dialog, which counts as exporting.
      await page.evaluate(() => { window.print = () => undefined; });
      const make = lit(page).getByRole('button', { name: /Print or save PDF|Download/ });
      await (touch ? make.tap() : make.click());
      await expect(chip(page)).toHaveAccessibleName(/^Learn$/);
      await expect(panel).toContainText('You finished Quick Start');
      await expect(panel.getByRole('group', { name: 'More guides' }).getByRole('button', { name: /^Go further with your Set/ })).toBeVisible();
      journey.assertClean();
    });
  });
}
