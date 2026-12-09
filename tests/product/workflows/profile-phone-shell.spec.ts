import { expect, test } from '@playwright/test';


for (const width of [320, 390]) {
  test(`@golden Profile keeps its bottom rail and content clear at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/account?section=profile', { waitUntil: 'networkidle' });

    const heading = page.getByRole('heading', { name: /CardForge profile|Profile/ }).first();
    await expect(heading).toBeVisible();
    const box = await heading.boundingBox();
    expect(box!.x, 'content is not flush to the screen edge').toBeGreaterThanOrEqual(8);

    const rail = page.locator('[data-environment-status-items]');
    await expect(rail).toBeVisible();
    const items = await rail.locator(':scope > *').evaluateAll((nodes) => nodes
      .map((node) => node.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0)
      .map((rect) => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })));
    expect(items.length).toBeGreaterThan(1);
    const railBox = await rail.boundingBox();
    for (let index = 1; index < items.length; index += 1) {
      expect(items[index]!.left, `rail chip ${index} overlaps the one before it`).toBeGreaterThanOrEqual(items[index - 1]!.right - 1);
    }
    for (const item of items) expect(item.right).toBeLessThanOrEqual(railBox!.x + railBox!.width + 1);

    const storageRow = page.getByRole('button', { name: /Storage & connections/ });
    await storageRow.scrollIntoViewIfNeeded();
    const [rowBox, statusBox] = await Promise.all([storageRow.boundingBox(), page.locator('footer[aria-label="Environment status"]').boundingBox()]);
    expect(rowBox!.y + rowBox!.height, 'first utility row is not covered by the status bar').toBeLessThanOrEqual(statusBox!.y + 1);
  });
}

for (const viewport of [{ width: 390, height: 560 }, { width: 1280, height: 520 }]) {
  test(`@golden Profile content scrolls to its last utility at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/account?section=profile', { waitUntil: 'networkidle' });

    const scroller = page.locator('[data-profile-scroll]');
    await expect(scroller).toBeVisible();
    const metrics = await scroller.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
    expect(metrics.scrollHeight, 'content is taller than the viewport, so it must be scrollable').toBeGreaterThan(metrics.clientHeight);

    await scroller.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop), 'wheel scrolls the Profile content').toBeGreaterThan(0);

    const lastRow = page.locator('[id^="environment-object-profile-"]').last();
    await lastRow.scrollIntoViewIfNeeded();
    const [rowBox, statusBox] = await Promise.all([lastRow.boundingBox(), page.locator('footer[aria-label="Environment status"]').boundingBox()]);
    expect(rowBox!.y + rowBox!.height, 'last utility row is reachable above the status bar').toBeLessThanOrEqual(statusBox!.y + 1);
  });
}
