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
    // The bottom rail scrolls its own row on phones (EnvironmentFoundation .environmentRail), so every
    // chip must be reachable inside that scroll range, and the page itself must not widen.
    const reach = await rail.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, pageOverflow: document.documentElement.scrollWidth - innerWidth }));
    for (const item of items) expect(item.right - railBox!.x).toBeLessThanOrEqual(reach.scrollWidth + 1);
    expect(reach.pageOverflow, 'the rail does not widen the page').toBeLessThanOrEqual(1);
    // Scrolled to its end, the last visible chip sits inside the rail.
    const lastRight = await rail.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
      const visible = [...element.children].map((child) => child.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
      return visible.at(-1)!.right - element.getBoundingClientRect().right;
    });
    expect(lastRight).toBeLessThanOrEqual(1);

    const storageRow = page.getByRole('button', { name: /Connected accounts/ });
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
