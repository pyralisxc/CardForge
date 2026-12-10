import { expect, test } from '@playwright/test';
import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';

for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`@golden ${name}: focused card takes keys on open and the Set quick controls stay on screen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account');
    await openScaleSet(page, 100);

    const direction = page.locator('button[aria-label="Edit Set direction"]');
    await expect(direction).toBeVisible();

    const boardCard = page.locator('[data-desk-artifact-stage] button[data-artifact-id="scale-card-1"]');
    await boardCard.focus();
    await boardCard.press('Enter');
    const focusedCard = page.locator('[data-focused-artifact-workspace] button[data-artifact-id]');
    await expect(focusedCard).toHaveAttribute('data-artifact-id', 'scale-card-1');

    // The Set's quick controls fade behind the card; they are not unmounted mid-zoom.
    await expect(direction).toBeAttached();
    expect(Number(await direction.evaluate((node) => getComputedStyle(node.closest('[data-artifact-focused]')!).opacity))).toBeGreaterThan(0.2);

    // No click: the card already holds keyboard focus.
    await expect(focusedCard).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(focusedCard).toHaveAttribute('data-artifact-id', 'scale-card-2');
    await expect(focusedCard).toBeFocused();
    await page.keyboard.press('d');
    await expect(focusedCard).toHaveAttribute('data-artifact-id', 'scale-card-3');
    await page.keyboard.press('a');
    await expect(focusedCard).toHaveAttribute('data-artifact-id', 'scale-card-2');
  });
}
