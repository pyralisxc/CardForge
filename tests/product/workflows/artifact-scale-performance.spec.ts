import { expect, test, type Page, type TestInfo } from '@playwright/test';

import {
  closeScaleSet,
  installBrowserPerformanceObservers,
  openScaleSet,
  readBrowserPerformanceEvidence,
  resetLongTasks,
  seedGuestScaleWorkspace,
  type ProjectScale,
} from './helpers/projectScaleBrowser';

const READY_TIMEOUT = 120_000;
const OPEN_BUDGET_MS: Record<ProjectScale, number> = { 100: 2_000, 500: 3_500, 1000: 5_000 };
const INTERACTION_BUDGET_MS = 2_000;
const MAX_LONG_TASK_MS = 1_000;

const attachEvidence = async (testInfo: TestInfo, name: string, value: unknown) => {
  console.info(`[cardforge-browser-evidence:${name}] ${JSON.stringify(value)}`);
  await testInfo.attach(name, {
    body: Buffer.from(JSON.stringify(value, null, 2)),
    contentType: 'application/json',
  });
};

const prepareScalePage = async (page: Page, cardCount: ProjectScale, options: { additionalSets?: number } = {}) => {
  await installBrowserPerformanceObservers(page);
  await seedGuestScaleWorkspace(page, cardCount, options);
  await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
  await expect(page.locator('[data-desk-toolbar]')).toBeVisible();
  await expect(page.getByRole('button', { name: new RegExp(`^(Select|Selected) ${cardCount} Card Scale Set`) })).toBeVisible();
};

const elapsed = async (action: () => Promise<void>) => {
  const startedAt = Date.now();
  await action();
  return Date.now() - startedAt;
};

test.describe('large Artifact browser evidence', () => {
  test.describe.configure({ timeout: READY_TIMEOUT });

  test('keeps same-name Template headers framed and Stack captions readable', async ({ page }) => {
    const name = 'A long shared Template name that must not wrap into the Artifacts below it';
    await seedGuestScaleWorkspace(page, 100, { mixedTemplates: true, cardLimit: 4, templatePatch: { name } });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await openScaleSet(page, 100);
    await page.getByRole('button', { name: /^Organize/ }).click();
    await page.getByRole('combobox', { name: 'Arrange cards', exact: true }).click();
    await page.getByRole('option', { name: 'Arrange as grid', exact: true }).click();
    await page.getByRole('combobox', { name: 'Group cards', exact: true }).click();
    await page.getByRole('option', { name: 'By Template', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Fit Work', exact: true }).click();
    const headers = page.locator('[data-artifact-group-label]');
    await expect(headers).toHaveCount(2);
    await expect(headers.locator('strong')).toHaveText([`1. ${name}`, `2. ${name}`]);
    await expect(headers.locator('span')).toHaveText(['3', '1']);
    await expect(page.locator('[data-desk-artifact-stage] [data-artifact-id]')).toHaveCount(4);
    await expect.poll(async () => {
      const stage = await page.locator('[data-desk-artifact-stage]').boundingBox();
      const headingBoxes = await headers.evaluateAll((nodes) => nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      }));
      const cardBoxes = await page.locator('[data-desk-artifact-stage] [data-artifact-id]').evaluateAll((nodes) => nodes.map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return { x, y, width, height };
      }));
      return stage !== null && headingBoxes.every((heading) => (
        heading.x >= stage.x && heading.y >= stage.y
        && heading.x + heading.width <= stage.x + stage.width
        && heading.y + heading.height <= stage.y + stage.height
        && cardBoxes.every((card) => (
          heading.x + heading.width <= card.x || card.x + card.width <= heading.x
          || heading.y + heading.height <= card.y || card.y + card.height <= heading.y
        ))
      ));
    }).toBe(true);
    for (const header of await headers.all()) await expect(header).toHaveCSS('white-space', 'nowrap');
    await page.getByRole('button', { name: /^Organize/ }).click();
    await page.getByRole('combobox', { name: 'Arrange cards', exact: true }).click();
    await page.getByRole('option', { name: 'Arrange as stacks', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Fit Work', exact: true }).click();
    const captions = page.locator('[data-desk-artifact-stage] [data-artifact-id] > strong:visible');
    await expect(captions).toHaveCount(2);
    await expect(page.locator('[data-desk-artifact-stage] [data-artifact-id]')).toHaveCount(4);
    await expect(headers.locator('span')).toHaveText(['3', '1']);
    const first = page.locator('[data-desk-artifact-stage] [data-artifact-id]').first();
    await first.focus();
    await first.press('Space');
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(first.locator(':scope > strong')).toBeVisible();
    await expect(captions).toHaveCount(2);
    await expect.poll(() => captions.evaluateAll((nodes) => {
      const boxes = nodes.map((node) => node.getBoundingClientRect());
      return boxes.every((box, index) => boxes.slice(index + 1).every((other) => (
        box.right <= other.left || other.right <= box.left || box.bottom <= other.top || other.bottom <= box.top
      )));
    })).toBe(true);
    await page.getByRole('button', { name: /^Organize/ }).click();
    await page.getByRole('combobox', { name: 'Arrange cards', exact: true }).click();
    await page.getByRole('option', { name: 'Arrange as grid', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Fit Work', exact: true }).click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(headers).toHaveCount(2);
    await expect(page.locator('[data-desk-artifact-stage] [data-artifact-id]')).toHaveCount(4);
    await expect.poll(async () => {
      const toolbar = await page.getByRole('toolbar', { name: 'Selection actions', exact: true }).boundingBox();
      const stage = await page.locator('[data-desk-artifact-stage]').boundingBox();
      const headingBoxes = await headers.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().y));
      return toolbar !== null && stage !== null && stage.y >= toolbar.y + toolbar.height
        && headingBoxes.every((y) => y >= stage.y);
    }).toBe(true);
  });

  for (const cardCount of [100, 500, 1000] as const) {
    test(`${cardCount} Artifacts stay complete, culled, and responsive`, async ({ page }, testInfo) => {
      await prepareScalePage(page, cardCount);
      await resetLongTasks(page);

      const openMs = await openScaleSet(page, cardCount, { expectOpeningMotion: cardCount <= 160 });
      const visualArtifacts = page.locator('[data-desk-artifact-stage] [data-artifact-id]');
      const expensivePreviews = page.locator('[data-artifact-scene] [data-scene-depth="board"] [id^="card-preview-"]');
      const imageLedThumbnails = page.locator('[data-desk-artifact-stage] [data-card-preview-detail="thumbnail"]');
      const mountedVisuals = await visualArtifacts.count();
      expect(mountedVisuals).toBeGreaterThan(0);
      expect(mountedVisuals).toBeLessThanOrEqual(cardCount);
      await expect.poll(() => expensivePreviews.count()).toBeLessThanOrEqual(Math.min(160, mountedVisuals));
      const mountedExpensivePreviews = await expensivePreviews.count();
      const mountedImageLedThumbnails = await imageLedThumbnails.count();
      expect(mountedExpensivePreviews + mountedImageLedThumbnails).toBe(mountedVisuals);

      const panMs = await elapsed(async () => {
        await page.locator('[data-desk-artifact-stage]').evaluate((stage) => {
          stage.scrollTo({ left: stage.scrollWidth, top: stage.scrollHeight });
        });
        await expect(page.locator(`[data-artifact-id="scale-card-${cardCount}"]`)).toBeVisible();
      });

      const zoomMs = await elapsed(async () => {
        await page.getByRole('button', { name: 'Zoom in' }).click();
        await expect(page.getByText('115%', { exact: true })).toBeVisible();
      });

      const searchMs = await elapsed(async () => {
        const cardSearch = page.getByRole('searchbox', { name: 'Search cards in this Set', exact: true });
        await cardSearch.fill(`Scale Card ${String(cardCount).padStart(4, '0')}`);
        await expect(page.getByRole('button', { name: /^Organize/ })).toContainText('1 card');
        await cardSearch.fill('');
        await expect(page.getByRole('button', { name: /^Organize/ })).toContainText(`${cardCount} cards`);
      });

      await page.getByRole('button', { name: `Ordered Artifact navigator · ${cardCount}`, exact: true }).click();
      const orderedOptions = page.getByRole('option');
      await expect(orderedOptions).toHaveCount(cardCount);
      await expect(page.locator('[role="listbox"] [role="group"]')).toHaveCount(10);
      await orderedOptions.first().focus();
      await page.keyboard.press('PageDown');
      await expect(page.getByRole('group', { name: new RegExp('Group 2') }).getByRole('option').first()).toBeFocused();
      await page.keyboard.press('Home');
      await expect(orderedOptions.first()).toBeFocused();
      const selectionMs = await elapsed(async () => {
        await page.keyboard.press('Space');
        await expect(orderedOptions.first()).toHaveAttribute('aria-selected', 'true');
      });
      const jumpMs = await elapsed(async () => {
        await page.keyboard.press('End');
        await expect(orderedOptions.last()).toBeFocused();
        await page.keyboard.press('Enter');
        const foregroundArtifact = page.locator(`[data-focused-artifact-workspace] [data-artifact-id="scale-card-${cardCount}"]`);
        await expect(foregroundArtifact).toBeVisible();
        await expect(foregroundArtifact).toBeFocused();
        await expect(page.locator('[data-focused-artifact-workspace] [data-desk-artifact-stage]')).toHaveAttribute('data-artifact-focus-exclusive', 'false');
        await expect(page.locator('[data-focused-artifact-workspace] [data-artifact-id]')).toHaveCount(1);
        await expect(visualArtifacts).not.toHaveCount(1);
      });
      await page.evaluate(() => window.history.back());
      await expect(page.getByRole('button', { name: 'Back to Desk' })).toBeVisible();
      await expect(page.locator('[data-desk-artifact-stage]')).toHaveAttribute('data-artifact-focus-exclusive', 'false');
      await expect(orderedOptions.last()).toBeFocused();
      const closeMs = await closeScaleSet(page);
      const browserEvidence = await readBrowserPerformanceEvidence(page);

      expect(openMs).toBeLessThan(OPEN_BUDGET_MS[cardCount]);
      expect(panMs).toBeLessThan(INTERACTION_BUDGET_MS);
      expect(zoomMs).toBeLessThan(INTERACTION_BUDGET_MS);
      expect(searchMs).toBeLessThan(INTERACTION_BUDGET_MS);
      expect(selectionMs).toBeLessThan(INTERACTION_BUDGET_MS);
      expect(jumpMs).toBeLessThan(INTERACTION_BUDGET_MS);
      expect(closeMs).toBeLessThan(INTERACTION_BUDGET_MS);
      expect(browserEvidence.maxLongTaskMs).toBeLessThan(MAX_LONG_TASK_MS);

      await attachEvidence(testInfo, `artifact-scale-${cardCount}.json`, {
        cardCount,
        mountedVisuals,
        mountedExpensivePreviews,
        mountedImageLedThumbnails,
        timingsMs: { openMs, panMs, zoomMs, searchMs, selectionMs, jumpMs, closeMs },
        ...browserEvidence,
      });
    });
  }

  test('Artifact focus preserves exact Set context through Back and Escape', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await prepareScalePage(page, 100);
    await openScaleSet(page, 100);
    const focusedSetId = new URL(page.url()).searchParams.get('focus');
    expect(focusedSetId).toBeTruthy();

    const stage = page.locator('[data-desk-artifact-stage]:visible');
    const visibleArtifacts = stage.locator('[data-artifact-id]');
    const first = visibleArtifacts.first();
    const second = visibleArtifacts.nth(1);
    const firstId = await first.getAttribute('data-artifact-id');
    expect(firstId).toBeTruthy();
    await first.click({ modifiers: ['Control'] });
    await second.click({ modifiers: ['Control'] });
    const before = await stage.evaluate((node) => ({
      x: node.getAttribute('data-camera-x'),
      y: node.getAttribute('data-camera-y'),
      zoom: node.getAttribute('data-zoom'),
      mode: node.getAttribute('data-camera-mode'),
    }));
    const selectedBefore = await stage.locator('[data-artifact-id][aria-pressed="true"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-artifact-id')));
    const expectSetSelectionRestored = async () => {
      for (const id of selectedBefore) await expect(stage.locator(`[data-artifact-id="${id}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect(stage.locator('[data-artifact-id][aria-pressed="true"]')).toHaveCount(selectedBefore.length);
      await expect.poll(() => page.evaluate(() => history.state?.cardforgeCreatorContext?.session?.selection)).toEqual(selectedBefore);
    };

    await first.focus();
    await first.press('Enter');
    const focusedStage = page.locator('[data-focused-artifact-workspace] [data-desk-artifact-stage]');
    const primarySurface = page.locator('main[data-scroll="contained"]');
    const workSurface = page.getByRole('region', { name: 'Open work on Desk' });
    await expect(focusedStage).toHaveAttribute('data-artifact-focus-exclusive', 'false');
    await expect.poll(() => primarySurface.evaluate((node) => ({ left: node.scrollLeft, top: node.scrollTop }))).toEqual({ left: 0, top: 0 });
    await expect.poll(() => workSurface.evaluate((node) => ({ left: node.scrollLeft, top: node.scrollTop }))).toEqual({ left: 0, top: 0 });
    await expect.poll(async () => {
      const stageBox = await focusedStage.boundingBox();
      const surfaceBox = await primarySurface.boundingBox();
      if (!stageBox || !surfaceBox) return false;
      return stageBox.x >= surfaceBox.x
        && stageBox.y >= surfaceBox.y
        && stageBox.x + stageBox.width <= surfaceBox.x + surfaceBox.width
        && stageBox.y + stageBox.height <= surfaceBox.y + surfaceBox.height
        && stageBox.width / surfaceBox.width > 0.8;
    }).toBe(true);
    await expect(visibleArtifacts).not.toHaveCount(1);
    await expect(focusedStage.locator('[data-artifact-id]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Back to Set' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Design', exact: true })).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get('artifact')).toBe(firstId);
    const focusedWorkspace = page.locator('[data-focused-artifact-workspace]');
    await expect(focusedWorkspace).toHaveAttribute('data-focus-dismissal', 'background');
    const contextField = page.locator('[data-artifact-context-field][data-surface-authority="context"]');
    await expect(contextField).toBeVisible();
    expect(await contextField.evaluate((node) => {
      const style = getComputedStyle(node);
      return Number.parseFloat(style.opacity) > 0 && style.pointerEvents === 'none';
    })).toBe(true);
    const contextSceneArtifact = contextField.locator('[data-scene-slot-depth="board"][data-scene-inline-settled="board"]').first();
    await expect(contextSceneArtifact).toBeVisible();
    expect(await contextSceneArtifact.evaluate((node) => Number.parseFloat(getComputedStyle(node).opacity))).toBeGreaterThan(0);
    const inlineFocusedArtifact = focusedStage.locator(`[data-scene-slot-depth="focus"][data-scene-inline-settled="focus"]`);
    await expect(inlineFocusedArtifact).toBeVisible();
    await expect(page.locator('[data-scene-depth="focus"][data-scene-moving="true"]')).toHaveCount(0);
    await expect.poll(async () => focusedStage.locator(`[data-artifact-id="${firstId}"]`).evaluate((node) => Number.parseFloat(getComputedStyle(node).transitionDuration))).toBeLessThanOrEqual(0.001);
    await expect.poll(async () => {
      const focusedArtifactBox = await focusedStage.locator(`[data-artifact-id="${firstId}"]`).boundingBox();
      const focusedStageBox = await focusedStage.boundingBox();
      if (!focusedArtifactBox || !focusedStageBox) return 0;
      return focusedArtifactBox.height / focusedStageBox.height;
    }).toBeGreaterThan(0.55);

    await page.reload({ waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.locator('[data-focused-artifact-workspace] [data-desk-artifact-stage]')).toHaveAttribute('data-artifact-focus-exclusive', 'false');
    await expect(page.locator('[data-focused-artifact-workspace] [data-desk-artifact-stage] [data-artifact-id]')).toHaveCount(1);
    await expect(page.locator(`[data-focused-artifact-workspace] [data-artifact-id="${firstId}"]`)).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.get('artifact')).toBe(firstId);

    await page.evaluate(() => window.history.back());
    await expect(stage).toHaveAttribute('data-artifact-focus-exclusive', 'false');
    await expect(page.getByRole('button', { name: 'Back to Desk' })).toBeVisible();
    await expect.poll(() => stage.evaluate((node) => ({
      x: node.getAttribute('data-camera-x'),
      y: node.getAttribute('data-camera-y'),
      zoom: node.getAttribute('data-zoom'),
      mode: node.getAttribute('data-camera-mode'),
    }))).toEqual(before);
    await expectSetSelectionRestored();

    await page.locator(`[data-artifact-id="${firstId}"]`).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Back to Set' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Back to Desk' })).toBeVisible();
    await expectSetSelectionRestored();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();

    await page.goto(`/account?focus=${encodeURIComponent(focusedSetId!)}&artifact=${encodeURIComponent(firstId!)}`, { waitUntil: 'domcontentloaded', timeout: READY_TIMEOUT });
    await expect(page.locator('[data-focused-artifact-workspace] [data-desk-artifact-stage]')).toHaveAttribute('data-artifact-focus-exclusive', 'false');
    await expect(page.locator(`[data-focused-artifact-workspace] [data-artifact-id="${firstId}"]`)).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(page.getByRole('button', { name: 'Back to Desk' })).toBeVisible();
    await page.evaluate(() => window.history.back());
    await expect(page.locator('[data-desk="overview"]')).toBeVisible();
  });

  test('ordered navigator restores keyboard focus through Back, Escape, and browser Back', async ({ page }) => {
    await prepareScalePage(page, 100);
    await openScaleSet(page, 100);
    await page.getByRole('button', { name: 'Ordered Artifact navigator · 100', exact: true }).click();
    const option = page.getByRole('option').nth(12);
    const artifactId = await option.getAttribute('id').then((id) => id?.replace('ordered-artifact-', ''));
    expect(artifactId).toBeTruthy();

    const openFromNavigator = async () => {
      await option.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator(`[data-focused-artifact-workspace] [data-artifact-id="${artifactId}"]`)).toBeFocused();
      await expect(page.locator('[data-focused-artifact-workspace] [data-desk-artifact-stage]')).toHaveAttribute('data-artifact-focus-exclusive', 'false');
    };

    await openFromNavigator();
    await page.getByRole('button', { name: 'Back to Set' }).click();
    await expect(option).toBeFocused();

    await openFromNavigator();
    await page.keyboard.press('Escape');
    await expect(option).toBeFocused();

    await openFromNavigator();
    await page.evaluate(() => window.history.back());
    await expect(option).toBeFocused();
  });

  test('repeated focus and Design cycles keep post-warmup heap and transient UI growth bounded', async ({ page, context }, testInfo) => {
    test.setTimeout(300_000);
    await prepareScalePage(page, 100);
    const cdp = await context.newCDPSession(page);
    const collectHeap = async () => {
      await cdp.send('HeapProfiler.collectGarbage');
      return (await cdp.send('Runtime.getHeapUsage') as { usedSize: number }).usedSize;
    };
    const runCycle = async () => {
      await openScaleSet(page, 100);
      await page.getByRole('button', { name: 'Design', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Design', exact: true })).toBeVisible();
      await page.locator('[data-desk-context-rail][data-depth="tool"]').getByRole('button', { name: 'Done' }).click();
      await expect(page.getByRole('region', { name: 'Design', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Back to Desk' })).toBeVisible();
      await closeScaleSet(page);
      const closeStorageNotice = page.getByRole('button', { name: 'Close notification' });
      if (await closeStorageNotice.isVisible()) await closeStorageNotice.click();
    };

    for (let warmup = 0; warmup < 3; warmup += 1) await runCycle();
    const baselineDomNodes = await page.locator('*').count();
    const baselineHeap = await collectHeap();
    const baselineBrowserEvidence = await readBrowserPerformanceEvidence(page);
    const heapReadings = [baselineHeap];
    const measuredCycles = 8;
    for (let cycle = 0; cycle < measuredCycles; cycle += 1) {
      await runCycle();
      heapReadings.push(await collectHeap());
      expect(await page.getByRole('dialog').count()).toBe(0);
    }
    const finalDomNodes = await page.locator('*').count();
    const finalHeap = heapReadings.at(-1) ?? baselineHeap;
    const browserEvidence = await readBrowserPerformanceEvidence(page);
    const heapAllowance = Math.max(8 * 1024 * 1024, baselineHeap * 0.25);
    const heapGrowthPerCycle = Math.max(0, finalHeap - baselineHeap) / measuredCycles;
    const activeObjectUrlGrowth = browserEvidence.objectUrls.active - baselineBrowserEvidence.objectUrls.active;

    await attachEvidence(testInfo, 'artifact-lifecycle-soak.json', {
      warmupCycles: 3,
      measuredCycles,
      baselineDomNodes,
      finalDomNodes,
      heapReadings,
      heapAllowance,
      heapGrowthPerCycle,
      baselineObjectUrls: baselineBrowserEvidence.objectUrls,
      activeObjectUrlGrowth,
      ...browserEvidence,
    });
    expect(finalDomNodes).toBeLessThanOrEqual(baselineDomNodes + 25);
    expect(finalHeap).toBeLessThanOrEqual(baselineHeap + heapAllowance);
    expect(heapGrowthPerCycle).toBeLessThan(1024 * 1024);
    expect(activeObjectUrlGrowth).toBeLessThanOrEqual(0);
    await cdp.detach();
  });

  // Known product finding, not spec rot: since #deb067bc DeskPipelineTool statically imports
  // creator-workbench/client/template-test-output, so the Design chunk ('studio-ready') loads at Desk
  // baseline. Re-enable once the baseline bundle defers Design again.
  test.fixme('Desk baseline defers heavy contextual tool bundles until invocation', async ({ page }, testInfo) => {
    const scripts = new Set<string>();
    const scriptPayloads: Array<Promise<string>> = [];
    page.on('response', (response) => {
      if (response.request().resourceType() !== 'script') return;
      scripts.add(response.url());
      scriptPayloads.push(Promise.race([
        response.text().catch(() => ''),
        new Promise<string>((resolve) => setTimeout(() => resolve(''), 2_000)),
      ]));
    });
    await prepareScalePage(page, 100);
    await expect.poll(() => scripts.size).toBeGreaterThan(0);
    const baselineScripts = new Set(scripts);
    const baselinePayloadCount = scriptPayloads.length;
    const baselineCorpus = (await Promise.all(scriptPayloads.slice(0, baselinePayloadCount))).join('\n');
    const deferredMarkers = {
      design: 'studio-ready',
      output: 'raster-export-heading',
      pipeline: 'Unable to prepare a Pipeline submission.',
      owner: 'site-control-map-heading',
    } as const;
    for (const marker of Object.values(deferredMarkers)) expect(baselineCorpus).not.toContain(marker);

    await openScaleSet(page, 100);
    await page.getByRole('button', { name: 'Design', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Design', exact: true })).toBeVisible();
    await expect.poll(() => [...scripts].filter((url) => !baselineScripts.has(url)).length).toBeGreaterThan(0);
    const designDelta = [...scripts].filter((url) => !baselineScripts.has(url));
    await expect.poll(async () => (await Promise.all(scriptPayloads.slice(baselinePayloadCount))).join('\n').includes('studio-ready')).toBe(true);

    await attachEvidence(testInfo, 'desk-lazy-bundle-evidence.json', {
      baselineScriptCount: baselineScripts.size,
      designInvocationScriptCount: scripts.size,
      deferredScriptCount: designDelta.length,
      deferredScripts: designDelta.map((url) => new URL(url).pathname),
      absentBaselineMarkers: deferredMarkers,
      deterministicProxy: 'Browser-loaded script bodies exclude Design, Output, Pipeline, and Owner implementation markers at Desk baseline; Design invocation then fetches additional scripts containing the Studio marker.',
    });
  });
});
