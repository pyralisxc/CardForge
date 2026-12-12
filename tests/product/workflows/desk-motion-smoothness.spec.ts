import { expect, test, type Page } from '@playwright/test';
import { openScaleSet, seedGuestScaleWorkspace, waitForSpatialMove } from './helpers/projectScaleBrowser';

/**
 * Smoothness checks for the Desk's motion. Frame times are sampled with
 * requestAnimationFrame while the camera moves or a Set opens and closes, and
 * the main thread's long animation frames are summed. The budgets are loose
 * enough for a software-rendered development build, and tight enough to catch
 * the Desk rebuilding every tile on every frame again.
 */

type FrameEvidence = { frames: number; worstFrameMs: number; slowFrames: number; blockingMs: number };

const startSampling = (page: Page) => page.evaluate(() => {
  const target = window as typeof window & { __cfFrames?: { deltas: number[]; blocking: number; stop: () => void } };
  const deltas: number[] = [];
  let blocking = 0;
  let last = performance.now();
  let running = true;
  const tick = (now: number) => {
    deltas.push(now - last);
    last = now;
    if (running) requestAnimationFrame(tick);
  };
  requestAnimationFrame((now) => { last = now; requestAnimationFrame(tick); });
  let observer: PerformanceObserver | null = null;
  try {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) blocking += (entry as PerformanceEntry & { blockingDuration?: number }).blockingDuration ?? 0;
    });
    observer.observe({ type: 'long-animation-frame' });
  } catch {
    observer = null;
  }
  target.__cfFrames = { deltas, get blocking() { return blocking; }, stop: () => { running = false; observer?.disconnect(); } };
});

const stopSampling = (page: Page): Promise<FrameEvidence> => page.evaluate(() => {
  const target = window as typeof window & { __cfFrames?: { deltas: number[]; blocking: number; stop: () => void } };
  const sample = target.__cfFrames!;
  sample.stop();
  const deltas = sample.deltas.slice(1);
  return {
    frames: deltas.length,
    worstFrameMs: Math.round(Math.max(0, ...deltas)),
    slowFrames: deltas.filter((delta) => delta > 50).length,
    blockingMs: Math.round(sample.blocking),
  };
});

/** Counts React commits the way React DevTools does, so a check reads whether
 * the Desk re-rendered rather than how fast this machine is. */
const countReactCommits = (page: Page) => page.addInitScript(() => {
  const target = window as typeof window & { __cfCommits?: number; __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown };
  target.__cfCommits = 0;
  target.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE: () => undefined,
    onScheduleFiberRoot: () => undefined,
    onCommitFiberRoot: () => { target.__cfCommits = (target.__cfCommits ?? 0) + 1; },
    onCommitFiberUnmount: () => undefined,
    onPostCommitFiberRoot: () => undefined,
  };
});

/** One ctrl+wheel step per frame for 30 frames, the way a trackpad pinch arrives. */
const zoomBurst = (page: Page, selector: string) => page.evaluate(async (viewportSelector) => {
  const target = window as typeof window & { __cfCommits?: number };
  const node = document.querySelector<HTMLElement>(viewportSelector)!;
  const box = node.getBoundingClientRect();
  const commitsBefore = target.__cfCommits ?? 0;
  const busyFrames: number[] = [];
  let seen = commitsBefore;
  // A gap longer than the camera's settle delay lets it settle mid-burst, which
  // is a real (allowed) commit. Busy test machines make such gaps; count them.
  let pauses = 0;
  let last = performance.now();
  for (let step = 0; step < 30; step += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const now = performance.now();
    if (step > 0 && now - last > 140) pauses += 1;
    last = now;
    if ((target.__cfCommits ?? 0) !== seen) busyFrames.push(step);
    seen = target.__cfCommits ?? 0;
    node.dispatchEvent(new WheelEvent('wheel', {
      deltaY: step < 15 ? -12 : 8, ctrlKey: true, bubbles: true, cancelable: true,
      clientX: box.left + box.width / 2, clientY: box.top + box.height / 2,
    }));
  }
  return { commits: (target.__cfCommits ?? 0) - commitsBefore, framesWithCommits: busyFrames.length, busyFrames, pauses, zoom: Number(node.dataset.zoom) };
}, selector);

test.describe('Desk motion smoothness', () => {
  test.setTimeout(180_000);

  test('@golden wheel zoom moves the camera without rebuilding the Desk each frame', async ({ page }, testInfo) => {
    await countReactCommits(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedGuestScaleWorkspace(page, 100, { additionalSets: 24 });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
    const viewport = page.locator('[data-desk-viewport]');
    await expect(viewport).toHaveAttribute('data-ready', 'true');
    await page.waitForTimeout(500);

    const zoomBefore = Number(await viewport.getAttribute('data-zoom'));
    await startSampling(page);
    const during = await zoomBurst(page, '[data-desk-viewport]');
    await page.waitForTimeout(400);
    const evidence = await stopSampling(page);
    await testInfo.attach('wheel-zoom-frames', { body: JSON.stringify({ ...evidence, ...during }), contentType: 'application/json' });
    console.log('DESK_ZOOM_FRAMES', JSON.stringify({ ...evidence, ...during }));
    expect(during.zoom).not.toBe(zoomBefore);
    // The camera paints itself; React only hears about it once it settles.
    // Rebuilding per frame shows as ~30 commits; a few stray ones from data
    // still arriving on a busy machine are not what this check is about.
    expect(during.commits).toBeLessThanOrEqual(6 + 2 * during.pauses);
    expect(evidence.frames).toBeGreaterThan(10);
    expect(evidence.worstFrameMs).toBeLessThan(400);
  });

  test('@golden zooming inside an open Set paints the camera without rebuilding the Set each frame', async ({ page }, testInfo) => {
    await countReactCommits(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await openScaleSet(page, 100);
    const stage = page.locator('[data-desk-artifact-stage]');
    await expect(stage).toBeVisible();
    await page.waitForTimeout(500);
    const zoomBefore = Number(await stage.getAttribute('data-zoom'));
    const during = await zoomBurst(page, '[data-desk-artifact-stage]');
    await page.waitForTimeout(400);
    await testInfo.attach('set-zoom-commits', { body: JSON.stringify(during), contentType: 'application/json' });
    console.log('SET_ZOOM_COMMITS', JSON.stringify(during));
    expect(during.zoom).not.toBe(zoomBefore);
    // A large zoom settles early each time it passes 1.6x, to bring more cards
    // into view, so some frames commit; most of the 30 must not.
    expect(during.framesWithCommits).toBeLessThanOrEqual(15 + during.pauses);
  });

  test('@golden opening and closing a Set runs as one move and leaves nothing behind', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedGuestScaleWorkspace(page, 100);
    await page.goto('/account', { waitUntil: 'domcontentloaded' });

    await startSampling(page);
    await openScaleSet(page, 100);
    const opening = await stopSampling(page);
    await expect(page.locator('[data-spatial-transition-copy]')).toHaveCount(0);
    await expect(page.locator('[data-set-object][data-presentation="focused"]')).toBeVisible();

    await startSampling(page);
    await page.getByRole('button', { name: 'Back to Desk' }).click();
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();
    await waitForSpatialMove(page);
    const closing = await stopSampling(page);
    await expect(page.locator('[data-spatial-transition-copy]')).toHaveCount(0);
    await expect(page.locator('[data-set-object][data-presentation="focused"]')).toHaveCount(0);

    await testInfo.attach('set-open-close-frames', { body: JSON.stringify({ opening, closing }), contentType: 'application/json' });
    console.log('SET_OPEN_CLOSE_FRAMES', JSON.stringify({ opening, closing }));
    for (const evidence of [opening, closing]) {
      expect(evidence.frames).toBeGreaterThan(5);
      expect(evidence.worstFrameMs).toBeLessThan(1_000);
    }
  });
});

test('@golden keyboard focus on an off-screen Set moves the Desk camera, not a hidden scroll', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await seedGuestScaleWorkspace(page, 100, { additionalSets: 24 });
  await page.goto('/account', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible();
  const viewport = page.locator('[data-desk-viewport]');
  await expect(viewport).toHaveAttribute('data-ready', 'true');
  for (let step = 0; step < 25; step += 1) await viewport.dispatchEvent('wheel', { deltaY: -40, ctrlKey: true });
  await page.waitForTimeout(400);
  const sets = page.getByRole('button', { name: /^(Select|Selected) / });
  const last = sets.last();
  await last.evaluate((node) => (node as HTMLElement).focus());
  await page.waitForTimeout(300);
  // The camera stays the only owner of where the Desk looks.
  expect(await viewport.evaluate((node) => ({ left: node.scrollLeft, top: node.scrollTop }))).toEqual({ left: 0, top: 0 });
  const tile = await last.boundingBox();
  const frame = await viewport.boundingBox();
  expect(tile && frame && tile.x + tile.width > frame.x && tile.x < frame.x + frame.width
    && tile.y + tile.height > frame.y && tile.y < frame.y + frame.height).toBe(true);
});
