import { devices, expect, test, type Download, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { buildCardForgeProjectSnapshot, encodeCardForgeProjectPackage } from '@/features/project/lib/projectPackageCodec';
import { createProjectScaleFixture } from '../../fixtures/projectScale';
import { seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { expectNoHorizontalOverflow, watchJourney } from './helpers/journeyGuards';

// Frozen guest journey (no account): open a .cardforge Set, reload, export PNG ZIP and
// Tabletop Simulator ZIP, open browser print. Agents read this test's output instead of
// browsing. Layout is asserted via aria snapshots and overflow checks, never pixels.
const { defaultBrowserType: _ignored, ...iPhone13 } = devices['iPhone 13'];
const viewports = [
  { name: 'desktop', use: { viewport: { width: 1180, height: 757 } }, mobile: false },
  { name: 'iPhone 13', use: iPhone13, mobile: true },
] as const;

const setFile = async () => {
  const document = createProjectScaleFixture(100, { uniqueArtwork: true });
  document.version = 2;
  document.storedCards = document.storedCards.slice(0, 2);
  return {
    name: 'journey.cardforge', mimeType: 'application/octet-stream',
    buffer: Buffer.from(await encodeCardForgeProjectPackage(await buildCardForgeProjectSnapshot({ document, name: 'Journey Set' }))),
  };
};
const pngCount = async (download: Download) => {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(Buffer.from(chunk));
  const zip = await JSZip.loadAsync(Buffer.concat(chunks));
  return Object.values(zip.files).filter((file) => file.name.endsWith('.png')).length;
};
const firstCard = (page: Page) => page.getByRole('button', { name: /^Scale Card 0001\./ });
const expectOpenSet = async (page: Page) => {
  await expect(firstCard(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Creative context', exact: true })).toMatchAriaSnapshot(`
    - button "Back to Desk"
    - strong: 100 Card Scale Set
  `);
};
const openOutput = async (page: Page, mobile: boolean) => {
  if (mobile) {
    await page.getByRole('button', { name: 'More Set actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Output', exact: true }).click();
  } else await page.getByRole('button', { name: 'Output', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Output Set', exact: true })).toBeVisible();
};
const choose = async (page: Page, label: 'File type' | 'Layout', option: string) => {
  const control = page.getByRole('combobox', { name: label, exact: true });
  if ((await control.textContent())?.trim() === option) return;
  await control.click();
  await page.getByRole('option', { name: option, exact: true }).click();
};

for (const { name, use, mobile } of viewports) {
  test.describe(`guest journey on ${name}`, () => {
    test.use(use);

    test('@golden opens a Set file, survives reload, exports PNG and Tabletop ZIPs, opens print', async ({ page }) => {
      test.setTimeout(150_000);
      const journey = watchJourney(page);
      await page.addInitScript(() => {
        (window as unknown as { printRequests: number }).printRequests = 0;
        window.print = () => { (window as unknown as { printRequests: number }).printRequests += 1; };
      });

      // Empty Desk -> New Set -> open file
      await seedGuestScaleWorkspace(page, 100, { emptyDesk: true });
      await page.goto('/account', { waitUntil: 'domcontentloaded' });
      await expect(page.getByText('Your desk is ready', { exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page, 'empty Desk');
      await page.getByRole('button', { name: 'Create your first Set', exact: true }).click();
      const chooser = page.getByRole('dialog', { name: 'Start a new Set', exact: true });
      await chooser.getByLabel('Choose a .cardforge Set file', { exact: true }).setInputFiles(await setFile());
      await expect(chooser).toHaveCount(0);
      await expectOpenSet(page);
      await expectNoHorizontalOverflow(page, 'opened Set');

      // Reload persistence
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expectOpenSet(page);
      await expectNoHorizontalOverflow(page, 'reloaded Set');

      // Output surface
      await openOutput(page, mobile);
      await expectNoHorizontalOverflow(page, 'Output');
      await expect(page.getByRole('region', { name: 'Output Set', exact: true })).toMatchAriaSnapshot(`
        - region "Output Set":
          - heading "Output Set" [level=2]
          - region "Output 100 Card Scale Set":
            - combobox "File type"
            - combobox "Layout"
      `);

      // PNG ZIP
      await choose(page, 'File type', 'PNG');
      await choose(page, 'Layout', 'Individual images');
      const png = page.waitForEvent('download');
      await page.getByRole('button', { name: /^Download PNG set/ }).click();
      expect(await pngCount(await png)).toBeGreaterThan(0);

      // Tabletop Simulator ZIP
      await choose(page, 'Layout', 'Tabletop Simulator');
      const tabletop = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download Tabletop Simulator ZIP' }).click();
      expect(await pngCount(await tabletop)).toBeGreaterThan(0);

      // Print view
      await choose(page, 'File type', 'PDF');
      await page.getByRole('button', { name: 'Print or save PDF', exact: true }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { printRequests: number }).printRequests)).toBe(1);
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await expectNoHorizontalOverflow(page, 'after print');

      journey.assertClean();
    });
  });
}
