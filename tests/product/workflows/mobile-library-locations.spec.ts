import { devices, expect, test, type Locator, type Page } from '@playwright/test';

import { openScaleSet, seedGuestScaleWorkspace } from './helpers/projectScaleBrowser';
import { createProjectScaleFixture } from '../../fixtures/projectScale';
import { buildCardForgeProjectSnapshot, createCardForgeProjectPackageBlob } from '@/features/project/lib/projectPackageCodec';

/** The one painted copy of the scene card at a depth: its travelling frame, or
 * the inline copy once it has settled into place. */
const sceneCard = (page: Page, depth: string) => page.locator(
  `[data-scene-depth="${depth}"]:not([data-scene-painted-inline]), [data-scene-inline-settled="${depth}"]`,
);

test.use({ ...devices['Pixel 7'] });

test.describe('mobile Library location tools', () => {
  test('opens a Set from a readable secondary folder without changing the primary folder', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(FileSystemDirectoryHandle.prototype, 'queryPermission', { configurable: true, value: async function (this: FileSystemDirectoryHandle, options?: { mode?: string }) {
        if (this.name !== 'secondary-folder') return 'granted';
        return options?.mode === 'readwrite' ? sessionStorage.getItem('secondary-write') ?? 'denied' : sessionStorage.getItem('secondary-read') ?? 'prompt';
      } });
      Object.defineProperty(FileSystemDirectoryHandle.prototype, 'requestPermission', { configurable: true, value: async function (this: FileSystemDirectoryHandle, options?: { mode?: string }) {
        if (this.name !== 'secondary-folder') return 'granted';
        if (options?.mode === 'readwrite') return sessionStorage.getItem('secondary-write') ?? 'denied';
        sessionStorage.setItem('secondary-read', 'granted'); return 'granted';
      } });
      const getFile = FileSystemFileHandle.prototype.getFile;
      FileSystemFileHandle.prototype.getFile = async function () {
        const state = window as typeof window & { pauseSecondaryRead?: boolean; releaseSecondaryRead?: () => void };
        if (this.name === 'secondary.cardforge' && state.pauseSecondaryRead) {
          state.pauseSecondaryRead = false;
          await new Promise<void>((resolve) => { state.releaseSecondaryRead = resolve; });
        }
        return Reflect.apply(getFile, this, []);
      };
    });
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
    const document = createProjectScaleFixture(100);
    document.storedCards = document.storedCards.slice(0, 2);
    const snapshot = await buildCardForgeProjectSnapshot({ document, name: 'Secondary folder copy' });
    const bytes = Array.from(new Uint8Array(await (await createCardForgeProjectPackageBlob(snapshot)).arrayBuffer()));
    await page.evaluate(async (packageBytes) => {
      const root = await navigator.storage.getDirectory();
      const primary = await root.getDirectoryHandle('primary-folder', { create: true });
      const secondary = await root.getDirectoryHandle('secondary-folder', { create: true });
      const writable = await (await secondary.getFileHandle('secondary.cardforge', { create: true })).createWritable();
      await writable.write(new Uint8Array(packageBytes)); await writable.close();
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('key-value', 'readwrite'); const store = tx.objectStore('key-value');
        const a = { handle: primary, folderName: 'primary-folder', sourceRevision: null, lastSavedAt: null, folderOnly: true };
        const b = { handle: secondary, folderName: 'secondary-folder', sourceRevision: null, lastSavedAt: null, folderOnly: true };
        for (const scope of ['guest', 'local']) { store.put(a, `project-assets:${scope}:local-project-folder-binding`); store.put([a, b], `project-assets:${scope}:local-project-folder-list`); }
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, bytes);
    await page.goto('/account?section=library&tool=locations', { waitUntil: 'domcontentloaded' });
    const locations = page.getByRole('region', { name: 'Locations', exact: true });
    await locations.getByRole('button', { name: /Local folders/ }).click();
    await locations.getByRole('button', { name: 'secondary-folder', exact: true }).click();
    await locations.getByRole('button', { name: 'Reconnect secondary-folder', exact: true }).click();
    await locations.getByRole('button', { name: 'Open secondary.cardforge', exact: true }).click();
    await expect(page.locator('[data-desk="focused"]').first()).toBeVisible();
    for (const width of [768, 800]) {
      await page.setViewportSize({ width, height: 844 });
      const rail = page.locator('[data-desk-context-rail][data-depth="set"]');
      expect((await rail.boundingBox())!.height).toBeLessThanOrEqual(56);
      await rail.getByRole('button', { name: 'Folder save options', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Save to folder secondary-folder', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Save as new copy', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
    }
    document.cardSets[0]!.name = 'Changed secondary folder Set';
    const changed = await buildCardForgeProjectSnapshot({ document, name: 'Changed secondary folder Set' });
    const changedBytes = Array.from(new Uint8Array(await (await createCardForgeProjectPackageBlob(changed)).arrayBuffer()));
    await page.evaluate(async (packageBytes) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('secondary-folder');
      const writable = await (await dir.getFileHandle('secondary.cardforge')).createWritable();
      await writable.write(new Uint8Array(packageBytes)); await writable.close();
      // This disposable fixture represents an already-verified Set binding;
      // the separate read-only open above deliberately starts unverified.
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('key-value', 'readwrite'); const cursor = tx.objectStore('key-value').openCursor();
        cursor.onsuccess = () => { const item = cursor.result; if (!item) return; if (typeof item.key === 'string' && item.key.includes(':local-work-folder-binding:') && item.value?.folderName === 'secondary-folder') item.update({ ...item.value, verifiedSetScope: true }); item.continue(); };
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      });
      db.close(); window.dispatchEvent(new Event('cardforge:local-folder-changed'));
      sessionStorage.setItem('secondary-write', 'granted');
      (window as typeof window & { pauseSecondaryRead?: boolean }).pauseSecondaryRead = true;
    }, changedBytes);
    await expect.poll(() => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); });
      const keys = await new Promise<IDBValidKey[]>((resolve) => { const request = db.transaction('key-value').objectStore('key-value').getAllKeys(); request.onsuccess = () => resolve(request.result); });
      db.close(); return keys.some((key) => typeof key === 'string' && key.includes(':local-work-folder-binding:'));
    })).toBe(true);
    await page.setViewportSize({ width: 800, height: 400 });
    await page.getByRole('button', { name: 'Folder save options', exact: true }).click();
    await page.getByRole('button', { name: 'Save to folder secondary-folder', exact: true }).click();
    await expect.poll(() => page.evaluate(() => Boolean((window as typeof window & { releaseSecondaryRead?: () => void }).releaseSecondaryRead))).toBe(true);
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as typeof window & { releaseSecondaryRead: () => void }).releaseSecondaryRead());
    const conflict = page.getByRole('alert').filter({ hasText: 'folder file has changed' });
    await expect(conflict).toBeVisible();
    const cancel = conflict.getByRole('button', { name: 'Cancel', exact: true });
    await cancel.scrollIntoViewIfNeeded(); await expect(cancel).toBeInViewport(); await cancel.click();
    await expect(conflict).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTitle('Open Locations', { exact: true }).click();
    await page.getByRole('button', { name: /Local folders/ }).click();
    await expect(page.getByText('Default for new saves: primary-folder', { exact: true })).toBeVisible();
  });
  test('finishes an interrupted folder move and reopens the same Set', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: async () => await (await navigator.storage.getDirectory()).getDirectoryHandle('interrupted-move', { create: true }) });
      const create = FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable = async function (...args) {
        const stream = await Reflect.apply(create, this, args) as FileSystemWritableFileStream;
        if (this.name.endsWith('.cardforge')) {
          const close = stream.close.bind(stream);
          Object.defineProperty(stream, 'close', { configurable: true, value: async () => { await close(); (window as unknown as { failNextWorkspaceCommit?: boolean }).failNextWorkspaceCommit = true; } });
        }
        return stream;
      };
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        const state = window as unknown as { failNextWorkspaceCommit?: boolean; workspaceCommitFailed?: boolean };
        if (state.failNextWorkspaceCommit && typeof key === 'string' && key.startsWith('project-workspace:') && key.endsWith(':workspace')) {
          state.failNextWorkspaceCommit = false; state.workspaceCommitFailed = true;
          throw new DOMException('Fixture workspace quota failure', 'QuotaExceededError');
        }
        return Reflect.apply(put, this, [value, key]);
      };
    });
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('[data-desk-arrival-phase="ready"]')).toBeVisible({ timeout: 45_000 });
    await openScaleSet(page, 100);
    await page.getByRole('button', { name: 'Save & move', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Save & move 100 Card Scale Set' });
    await dialog.getByText('Local project folder', { exact: true }).locator('../..').getByRole('button', { name: 'Move here', exact: true }).click();
    await expect(dialog.getByText('Folder copy saved; browser copy kept', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { workspaceCommitFailed?: boolean }).workspaceCommitFailed)).toBe(true);
    await dialog.getByRole('button', { name: 'Finish move', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-desk-set-object-id="set:scale-set-100"]')).toBeVisible();
    const reopened = page.getByRole('button', { name: /^(Select|Selected) 100 Card Scale Set/ });
    await reopened.click(); await reopened.press('Enter');
    await expect(page.locator('[data-set-spatial-stage] button[data-artifact-id]')).toHaveCount(2);
  });

  test('reports a partial multi-copy deletion and keeps the unconfirmed folder file', async ({ page }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(30_000);
    page.setDefaultNavigationTimeout(120_000);
    await page.addInitScript(() => {
      const original = FileSystemDirectoryHandle.prototype.removeEntry;
      FileSystemDirectoryHandle.prototype.removeEntry = async function (name, options) {
        if (name === 'partial.cardforge') throw new DOMException('Fixture interrupted removal', 'NotAllowedError');
        return await original.call(this, name, options);
      };
      Object.defineProperty(FileSystemDirectoryHandle.prototype, 'queryPermission', { configurable: true, value: async (options?: { mode?: string }) => sessionStorage.getItem(`partial-folder-${options?.mode ?? 'read'}`) ?? 'granted' });
      Object.defineProperty(FileSystemDirectoryHandle.prototype, 'requestPermission', { configurable: true, value: async (options?: { mode?: string }) => { sessionStorage.setItem(`partial-folder-${options?.mode ?? 'read'}`, 'granted'); return 'granted'; } });
    });
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
    const document = createProjectScaleFixture(100);
    document.storedCards = document.storedCards.slice(0, 2);
    const snapshot = await buildCardForgeProjectSnapshot({ document, name: 'Disposable folder copy' });
    const bytes = Array.from(new Uint8Array(await (await createCardForgeProjectPackageBlob(snapshot)).arrayBuffer()));
    await page.evaluate(async ({ bytes, revision }) => {
      const handle = await (await navigator.storage.getDirectory()).getDirectoryHandle('partial-copy-folder', { create: true });
      const writable = await (await handle.getFileHandle('partial.cardforge', { create: true })).createWritable();
      await writable.write(new Uint8Array(bytes)); await writable.close();
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('key-value', 'readwrite'); const store = tx.objectStore('key-value');
        for (const scope of ['guest', 'local']) {
          store.put(['scale-set-100'], `project-assets:${scope}:local-work-folder-binding-index`);
          store.put({ handle, workId: 'scale-set-100', workName: '100 Card Scale Set', folderName: 'partial-copy-folder', fileName: 'partial.cardforge', portableWorkId: 'scale-set-100', sourceRevision: revision, lastSavedAt: null, packageScope: 'set', verifiedSetScope: true }, `project-assets:${scope}:local-work-folder-binding:scale-set-100`);
        }
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, { bytes, revision: snapshot.manifest.projectRevision });
    await page.goto('/account?section=library&scope=personal', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Actions for 100 Card Scale Set', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByLabel(/Browser storage:/).check();
    await dialog.getByLabel(/Local folder:/).check();
    await dialog.getByRole('button', { name: 'Delete selected copies', exact: true }).click();
    const notices = page.getByRole('region', { name: 'Notifications (F8)' });
    await expect(notices.getByText(/Browser copy removed/)).toBeVisible();
    await expect(notices.getByText(/Local-folder file needs review/)).toBeVisible();
    const saved = await page.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('partial-copy-folder');
      return Array.from(new Uint8Array(await (await (await dir.getFileHandle('partial.cardforge')).getFile()).arrayBuffer()));
    });
    expect(saved).toEqual(bytes);
    await page.evaluate(() => { sessionStorage.setItem('partial-folder-read', 'prompt'); sessionStorage.setItem('partial-folder-readwrite', 'prompt'); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('[id="library-object-local-folder-work:scale-set-100"]')).toBeVisible();
    await page.getByTitle('Open Locations', { exact: true }).click();
    const locations = page.getByRole('region', { name: 'Locations', exact: true });
    await locations.getByRole('button', { name: /Local folders/ }).click();
    await locations.getByRole('button', { name: 'Reconnect partial-copy-folder', exact: true }).click();
    await expect(locations.getByText('Default for new saves: partial-copy-folder', { exact: true })).toBeVisible();
    await expect(locations.getByRole('region', { name: 'Local project folder contents' })).toContainText('100 Card Scale Set');
    await locations.getByRole('button', { name: 'Disconnect partial-copy-folder', exact: true }).click();
    await page.getByRole('button', { name: 'Close locations' }).click();
    await page.getByRole('button', { name: 'Actions for 100 Card Scale Set', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    const folderTrash = page.getByRole('alertdialog');
    await expect(folderTrash).toContainText('partial.cardforge');
    await folderTrash.getByRole('button', { name: 'Reconnect folder', exact: true }).click();
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('partial-folder-readwrite'))).toBe('granted');
    await folderTrash.getByLabel(/Local folder:/).check();
    await folderTrash.getByRole('button', { name: 'Delete selected copies', exact: true }).click();
    await expect(notices.getByText(/Local-folder file needs review/)).toContainText('could not confirm whether the folder file was removed', { timeout: 3000 });
    await page.getByTitle('Open Locations', { exact: true }).click();
    await locations.getByRole('button', { name: /Local folders/ }).click();
    await locations.getByRole('button', { name: 'Open partial.cardforge', exact: true }).click();
    await expect(page.getByRole('region', { name: '100 Card Scale Set', exact: true })).toBeVisible({ timeout: 45_000 });
  });
  test.describe.configure({ timeout: 120_000 });

  const expectTouchTarget = async (control: Locator) => {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 0.99 });
    const bounds = await control.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
  };

  for (const surface of ['Desk', 'Library'] as const) test(`@golden ${surface} Trash removes only the chosen device Set across Desk and Library`, async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { additionalSets: 2, cardLimit: 0 });
    const providerWrites: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/project-sources/google-drive') && !['GET', 'HEAD'].includes(request.method())) providerWrites.push(request.method());
    });
    const name = 'Touch Companion Set 1';
    const target = '[data-desk-set-object-id="set:touch-companion-1"]';
    const neighbor = '[data-desk-set-object-id="set:touch-companion-2"]';
    const libraryTarget = '[id="library-object-set:touch-companion-1"]';
    const libraryNeighbor = '[id="library-object-set:touch-companion-2"]';
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await expect(page.locator(target)).toBeVisible();
    await expect(page.getByRole('status', { name: 'Preparing CardForge Desk' })).toBeHidden();
    const actions = page.getByRole('button', { name: `Actions for ${name}`, exact: true });
    await expect(actions).toBeVisible();
    await actions.scrollIntoViewIfNeeded();
    expect(await actions.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return { matches: hit === button || button.contains(hit), hit: hit?.closest('[data-desk-set-object-id]')?.getAttribute('data-desk-set-object-id') ?? hit?.tagName ?? null, x: rect.x, y: rect.y };
    })).toMatchObject({ matches: true });
    if (surface === 'Library') await page.goto('/account?section=library&scope=personal', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toContainText(name);
    await expect(confirmation).toContainText('permanently deleted');
    await confirmation.getByRole('button', { name: 'Delete selected copies', exact: true }).click();
    await expect(confirmation).toHaveCount(0);
    await page.goto('/account?section=library&scope=personal', { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator(libraryTarget)).toHaveCount(0);
    await expect(page.locator(libraryNeighbor)).toBeVisible();
    await page.goto('/account', { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator(target)).toHaveCount(0);
    await expect(page.locator(neighbor)).toBeVisible();
    expect(providerWrites).toEqual([]);
  });

  test('@golden Profile makes the Desk-only Drive autosave opt-in explicit', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 2 });
    await page.goto('/account?section=profile');
    await page.getByText('Google Drive autosave settings', { exact: true }).click();
    const optIn = page.getByRole('checkbox', { name: 'Autosave the focused, linked Set to Google Drive' });
    await expect(optIn).toBeEnabled();
    await expect(optIn).not.toBeChecked();
    await expect(page.getByText(/Only a Set already linked to Drive can autosave while focused on Desk/)).toBeVisible();
    await optIn.check();
    await expect(optIn).toBeChecked();
    await expect.poll(() => page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('cardforge-browser-storage'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const saved = await new Promise<boolean>((resolve, reject) => {
        const store = db.transaction('key-value').objectStore('key-value');
        const keys = store.getAllKeys();
        keys.onsuccess = () => {
          const key = keys.result.find((entry) => typeof entry === 'string' && entry.startsWith('project-preferences:editor-preferences:v1:'));
          if (!key) { resolve(false); return; }
          const request = store.get(key);
          request.onsuccess = () => { try { resolve(JSON.parse(request.result).googleDriveAutosaveEnabled === true); } catch { resolve(false); } };
          request.onerror = () => reject(request.error);
        };
        keys.onerror = () => reject(keys.error);
      });
      db.close(); return saved;
    })).toBe(true);
    await page.reload();
    await page.getByText('Google Drive autosave settings', { exact: true }).click();
    await expect(optIn).toBeChecked();
  });

  for (const surface of ['Desk', 'Library', 'Profile'] as const) for (const width of [320, 390, 1440]) test(`@golden ${surface} ${surface === 'Profile' ? 'Connected accounts keeps its place' : 'Locations names device work and targets its Delete action'} at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await seedGuestScaleWorkspace(page, 100, { additionalSets: 1, cardLimit: 0 });
    await page.goto(surface === 'Desk' ? '/account' : surface === 'Profile' ? '/account?section=profile' : '/account?section=library&tool=locations', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    if (surface === 'Desk') await page.getByTitle('Open Locations', { exact: true }).click();
    let profileScroll = 0;
    if (surface === 'Profile') {
      await page.waitForLoadState('networkidle');
      const opener = page.getByRole('button', { name: /Connected accounts/ });
      await opener.scrollIntoViewIfNeeded();
      await opener.evaluate(element => element.addEventListener('click', () => { (window as typeof window & { profileOpenScroll?: number }).profileOpenScroll = document.querySelector('[data-profile-scroll], [data-scene-viewport]')?.scrollTop ?? 0; }, { capture: true, once: true }));
      await opener.click();
      profileScroll = await page.evaluate(() => (window as typeof window & { profileOpenScroll?: number }).profileOpenScroll ?? 0);
      const connections = page.getByRole('region', { name: 'Connected accounts', exact: true });
      await expect(connections).toBeVisible();
      expect(await page.evaluate(() => new URLSearchParams(location.search).get('utility'))).toBe('storage');
      await page.goBack();
      await expect(opener).toBeFocused();
      await page.goForward();
      await expect(connections).toBeVisible();
      // Profile links accounts only; where each Set is saved lives in Library > Locations.
      await expect(connections.getByRole('button', { name: /Browser storage/ })).toHaveCount(0);
      await expect(connections.getByRole('link', { name: 'Locations in the Library', exact: true })).toHaveAttribute('href', '/account?section=library&tool=locations');
      await page.getByRole('button', { name: 'Close profile tool' }).click();
      await expect(opener).toBeFocused();
      await expect(page).toHaveURL(/section=profile/);
      await expect.poll(() => page.evaluate(() => document.querySelector('[data-profile-scroll], [data-scene-viewport]')?.scrollTop ?? 0)).toBeCloseTo(profileScroll, 0);
      return;
    }
    const tool = page.getByRole('region', { name: 'Locations', exact: true });
    if (width < 768) {
      const account = page.getByRole('button', { name: 'Account and notifications', exact: true });
      await expect(account).toBeInViewport();
      const rail = page.locator('[data-environment-rail="top"]');
      await expect.poll(async () => {
        const [a, r] = await Promise.all([account.boundingBox(), rail.boundingBox()]);
        return Boolean(a && r && a.x >= r.x && a.x + a.width <= r.x + r.width + 1);
      }).toBe(true);
    }
    await tool.getByRole('button', { name: /Browser storage/ }).click();
    const contents = tool.getByRole('region', { name: 'Browser storage contents' });
    await expect.poll(() => tool.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    const screenshot = testInfo.outputPath('locations.png');
    await page.screenshot({ path: screenshot });
    await testInfo.attach('locations', { path: screenshot, contentType: 'image/png' });
    const row = contents.locator('div').filter({ has: page.getByText('Touch Companion Set 1', { exact: true }) }).filter({ has: page.getByRole('button', { name: 'Delete Touch Companion Set 1 from browser storage', exact: true }) }).last();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Delete Touch Companion Set 1 from browser storage', exact: true }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Touch Companion Set 1');
    await expect(confirm).toContainText('permanently deleted');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(row).toBeVisible();
  });

  test('@golden gives Locations the compact Task viewport while keeping its controls scrollable', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/account?section=library&tool=locations', { waitUntil: 'domcontentloaded', timeout: 120_000 });

    const tool = page.getByRole('region', { name: 'Locations', exact: true });
    await expect(tool).toBeVisible();
    await expect(page.locator('[aria-label="CardForge Library"] > [data-presentation-mode]')).toHaveAttribute('data-presentation-mode', 'task');

    const taskPanel = tool.locator(':scope > section');
    const taskGeometry = await taskPanel.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        top: rect.top,
        bottom: rect.bottom,
        viewportHeight: innerHeight,
        overflowY: style.overflowY,
      };
    });
    expect(taskGeometry.top).toBeGreaterThanOrEqual(0);
    expect(taskGeometry.bottom).toBeLessThanOrEqual(taskGeometry.viewportHeight + 1);
    expect(['auto', 'scroll']).toContain(taskGeometry.overflowY);
    const mobileNav = page.locator('[class*="mobileNav"]');
    await expect(mobileNav).toBeVisible();
    await expect.poll(async () => {
      const [toolPanel, primary] = await Promise.all([
        tool.locator(':scope > section').boundingBox(),
        page.locator('main').boundingBox(),
      ]);
      return Boolean(
        toolPanel
        && primary
        && Math.abs(toolPanel.y - primary.y) <= 1
        && Math.abs(toolPanel.height - primary.height) <= 1
      );
    }).toBe(true);

    const storage = tool.getByRole('region', { name: 'Where your Sets are saved', exact: true });
    const deviceLocation = storage.getByRole('button', { name: /Browser storage/ });
    await expectTouchTarget(deviceLocation);
    await deviceLocation.tap();
    await expect(tool.getByRole('heading', { name: 'Browser storage', exact: true })).toBeVisible();

    // Short enough that the opened location's contents must scroll inside the Task panel.
    await page.setViewportSize({ width: 320, height: 360 });
    const scrollState = await storage.evaluate((element) => {
      let owner: HTMLElement | null = element.parentElement;
      while (owner) {
        const style = getComputedStyle(owner);
        if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && owner.scrollHeight > owner.clientHeight + 1) {
          const before = owner.scrollTop;
          owner.scrollTop = owner.scrollHeight;
          return { before, after: owner.scrollTop, scrollHeight: owner.scrollHeight, clientHeight: owner.clientHeight };
        }
        owner = owner.parentElement;
      }
      return null;
    });
    expect(scrollState).not.toBeNull();
    expect(scrollState!.scrollHeight).toBeGreaterThan(scrollState!.clientHeight);
    expect(scrollState!.after).toBeGreaterThan(scrollState!.before);

    await tool.getByRole('button', { name: 'Close Browser storage', exact: true }).tap();
    const driveLocation = storage.getByRole('button', { name: /Google Drive/ });
    await expectTouchTarget(driveLocation);
    await driveLocation.tap();

    await expect(tool.getByRole('heading', { name: 'Google Drive', exact: true })).toBeVisible();
    // Linking Drive lives in Profile > Connected accounts; Locations points there.
    const connectedAccounts = tool.getByRole('link', { name: 'Profile > Connected accounts', exact: true });
    await connectedAccounts.scrollIntoViewIfNeeded();
    await expect(connectedAccounts).toHaveAttribute('href', '/account?section=profile&utility=storage');

    await test.info().attach('mobile-library-locations', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });

  test('@golden keeps Desk navigation, commands, status truth, and compact actions while focusing work', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100);
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });

    const search = page.getByRole('searchbox', { name: 'Search Desk work', exact: true });
    const searchTrigger = page.getByRole('button', { name: 'Search Desk work', exact: true });
    await expectTouchTarget(searchTrigger);
    await expect(page.getByRole('button', { name: 'Open commands', exact: true })).toHaveCount(0);
    const appHeader = page.locator('header[data-context="false"]');
    await expect(appHeader).toBeVisible();
    await expect(appHeader.getByRole('link', { name: 'Open the CardForge public site', exact: true })).toBeVisible();
    await expect(searchTrigger).toBeVisible();
    const deskSearchX = (await searchTrigger.boundingBox())!.x;

    const deskViewport = page.locator('[data-desk-viewport]');
    await expect(deskViewport).toBeVisible();
    const deskBounds = await deskViewport.boundingBox();
    expect(deskBounds?.height).toBeGreaterThan(480);
    await expect(page.getByRole('navigation', { name: 'Creative context', exact: true })).toHaveCount(0);

    const deskWorld = page.locator('[data-desk-world]');
    await expect(deskViewport).toHaveAttribute('data-grid', 'true');
    expect(await deskViewport.evaluate((node) => getComputedStyle(node).backgroundImage)).not.toBe('none');
    expect(await deskWorld.evaluate((node) => getComputedStyle(node).backgroundImage)).toBe('none');

    const toolbar = page.locator('[data-desk-toolbar]');
    await expect(toolbar.getByPlaceholder('Search Desk work')).toHaveCount(0);
    const filters = toolbar.locator('[data-mobile-desk-filters] > summary[aria-label="Open Desk filters"]');
    await expectTouchTarget(filters);
    const viewMenuTrigger = toolbar.getByRole('button', { name: 'Desk view controls', exact: true });
    await expectTouchTarget(viewMenuTrigger);
    await expect(toolbar.getByRole('button', { name: 'Zoom Desk out', exact: true })).toBeHidden();

    await viewMenuTrigger.tap();
    const viewMenu = page.getByRole('menu');
    await expect(viewMenu).toBeVisible();
    const gridToggle = viewMenu.getByRole('menuitem', { name: /grid$/i });
    await gridToggle.tap();
    await expect(viewMenu).toBeVisible();
    await gridToggle.tap();
    await expect(viewMenu).toBeVisible();
    await searchTrigger.tap();
    await expect(search).toBeFocused();
    await expect(viewMenu).toBeHidden();
    await page.getByRole('button', { name: 'Close search' }).tap();

    await filters.tap();
    await expect(toolbar.locator('[data-mobile-desk-filters]')).toHaveAttribute('open', '');
    const viewsFilter = toolbar.getByRole('button', { name: 'Choose Desk views', exact: true });
    await viewsFilter.tap();
    const filterMenu = page.getByRole('menu');
    await filterMenu.getByRole('menuitemcheckbox', { name: 'My work', exact: true }).tap();
    await expect(filterMenu).toBeVisible();
    await searchTrigger.tap();
    await expect(toolbar.locator('[data-mobile-desk-filters]')).not.toHaveAttribute('open', '');
    await page.getByRole('button', { name: 'Close search' }).tap();

    const status = page.locator('footer[aria-label="Environment status"]');
    const statusItems = status.locator('[data-environment-status-items]');
    await expect(status).toBeVisible();
    await expect(statusItems.getByRole('button', { name: 'Quick actions', exact: true })).toBeVisible();
    expect(await statusItems.evaluate((node) => ['auto', 'scroll'].includes(getComputedStyle(node).overflowX))).toBe(true);
    await expect(status.getByRole('button', { name: 'This browser · Saved', exact: true })).toBeVisible();
    await expect(status.getByText('This browser', { exact: true })).toBeVisible();
    await expect(status.getByText('Private creator desk', { exact: true })).toBeHidden();
    expect(await status.locator(':scope > div:first-child > *').evaluateAll((items) => items.every((item) => item.scrollWidth <= item.clientWidth + 1))).toBe(true);

    const storageStatus = page.getByTitle('Open Locations', { exact: true });
    await expectTouchTarget(storageStatus);
    await storageStatus.tap();
    const locations = page.getByRole('region', { name: 'Locations', exact: true });
    await expect(locations).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await expect(locations).toBeHidden();

    await openScaleSet(page, 100);
    const mobileNav = page.getByRole('navigation', { name: 'CardForge zones', exact: true });
    await expect(mobileNav).toBeVisible();
    // Focused creator depth keeps the same horizontally scrollable status rail;
    // Quick Actions is one compact item in that rail rather than a sibling bar.
    await expect(status).toBeVisible();
    await expect(statusItems.getByRole('button', { name: 'Quick actions', exact: true })).toBeVisible();
    await expect(statusItems.getByTitle('Open Locations', { exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Creative context', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to Desk', exact: true })).toBeVisible();
    const setSearch = page.getByRole('button', { name: 'Search cards in this Set', exact: true });
    expect(Math.abs((await setSearch.boundingBox())!.x - deskSearchX)).toBeLessThanOrEqual(1);
    for (const control of [statusItems.getByRole('button', { name: 'This browser · Saved', exact: true }), statusItems.getByTitle('Open Locations', { exact: true })]) {
      // The rail scrolls horizontally and its items fit differently per font; each must be reachable.
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2)).toBe(true);

    const artifactStage = page.locator('[data-desk-artifact-stage]');
    const viewControls = page.locator('[data-set-view-controls]');
    await expect(artifactStage).toHaveAttribute('data-grid', 'true');
    const artifactWorld = artifactStage.locator('[data-artifact-world]');
    expect(await artifactStage.evaluate((node) => getComputedStyle(node).backgroundImage)).not.toBe('none');
    expect(await artifactWorld.evaluate((node) => getComputedStyle(node).backgroundImage)).toBe('none');
    expect(await page.evaluate(() => {
      const stage = document.querySelector('[data-desk-artifact-stage]')?.getBoundingClientRect();
      const controls = document.querySelector('[data-set-view-controls]')?.getBoundingClientRect();
      return Boolean(stage && controls && controls.top >= stage.bottom - 1);
    })).toBe(true);
    await expect(viewControls).toBeVisible();

    await artifactStage.locator('button[data-artifact-id="scale-card-1"]').click();
    const selectionActions = page.getByRole('toolbar', { name: 'Selection actions', exact: true });
    await expect(selectionActions.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
    await expect(selectionActions.getByRole('button', { name: 'More selection actions', exact: true })).toBeVisible();
    expect(await selectionActions.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await selectionActions.getByRole('button', { name: 'More selection actions', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Duplicate', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 320, height: 667 });
    await expect.poll(async () => page.evaluate(() => {
      const stage = document.querySelector('[data-desk-artifact-stage]')?.getBoundingClientRect();
      const controls = document.querySelector('[data-set-view-controls]')?.getBoundingClientRect();
      return Boolean(
        stage
        && controls
        && controls.top >= stage.bottom - 1
        && controls.bottom <= innerHeight + 1
        && document.documentElement.scrollWidth <= innerWidth + 2
      );
    })).toBe(true);

    const selectedCard = page.locator('button[data-artifact-id="scale-card-1"]');
    await selectedCard.focus();
    await selectedCard.press('Enter');
    await expect(page.locator('[data-focused-artifact-workspace]')).toBeVisible();
    await expect(page.locator('[data-mobile-environment-navigation]')).toBeVisible();
    await expect.poll(async () => page.evaluate(() => {
      const workspace = document.querySelector('[data-focused-artifact-workspace]');
      const stage = workspace?.querySelector('[data-desk-artifact-stage]')?.getBoundingClientRect();
      const controls = workspace?.querySelector('[aria-label="Focused Card tools"]')?.getBoundingClientRect();
      return Boolean(
        stage
        && controls
        && controls.top >= stage.bottom - 1
        && controls.bottom <= innerHeight + 1
        && document.documentElement.scrollWidth <= innerWidth + 2
      );
    })).toBe(true);

    await test.info().attach('mobile-desk-capability-parity', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  });

  test('@golden edits a focused Artifact in place without overlapping the mobile stage, inspector, or rails', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 5, exportSample: true, staleToolTemplate: true });
    await page.setViewportSize({ width: 320, height: 667 });
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await openScaleSet(page, 100);

    const boardCard = page.locator('button[data-artifact-id="scale-card-1"]');
    await boardCard.focus();
    await boardCard.press('Enter');

    const workspace = page.locator('[data-focused-artifact-workspace]');
    await page.getByRole('button', { name: 'Browse this Set' }).click();
    await page.getByRole('button', { name: 'Open Card to the right' }).click();
    const focusedCard = page.locator('[data-focused-artifact-workspace] button[data-focused="true"][data-artifact-id]');
    const forwardCardId = await focusedCard.getAttribute('data-artifact-id');
    expect(forwardCardId).not.toBe('scale-card-1');
    await page.goBack();
    await expect(focusedCard).toHaveAttribute('data-artifact-id', 'scale-card-1');
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(workspace).toHaveAttribute('data-editing', 'true');

    const titleTarget = page.locator('[data-field-element-id="scale-template-title"]');
    await expect(titleTarget).toBeVisible();
    await expect.poll(async () => {
      const bounds = await titleTarget.boundingBox();
      return bounds ? Math.min(bounds.width, bounds.height) : 0;
    }).toBeGreaterThanOrEqual(44);
    await titleTarget.tap();

    const titleInput = page.getByRole('textbox', { name: 'Card Name', exact: true });
    await expect(titleInput).toHaveValue('Scale Card 0001');
    await titleInput.fill('Draft Mobile Artifact');
    await expect(sceneCard(page, 'edit')).toContainText('Draft Mobile Artifact');
    await page.getByLabel('Focused Card tools', { exact: true }).getByRole('button', { name: /Show back of/ }).click();
    await page.getByRole('button', { name: 'All fields', exact: true }).click();
    await expect(titleInput).toHaveValue('Back · Scale Card 0001');
    await titleInput.fill('Draft Back Artifact');
    await page.goForward();
    await expect(focusedCard).toHaveAttribute('data-artifact-id', forwardCardId!);
    await page.goBack();
    await expect(workspace).toHaveAttribute('data-editing', 'true');
    await page.getByRole('button', { name: 'All fields', exact: true }).click();
    await expect(titleInput).toHaveValue('Draft Back Artifact');
    await page.getByLabel('Focused Card tools', { exact: true }).getByRole('button', { name: /Show front of/ }).click();
    await page.locator('[data-field-element-id="scale-template-title"]').tap();
    await expect(titleInput).toHaveValue('Draft Mobile Artifact');
    await page.goBack();
    await expect(workspace).toHaveCount(0);
    await expect(boardCard).toContainText('Scale Card 0001');
    await page.goForward();
    await expect(workspace).toHaveAttribute('data-editing', 'true');
    await page.locator('[data-field-element-id="scale-template-title"]').tap();
    await expect(titleInput).toHaveValue('Draft Mobile Artifact');
    await page.goBack();
    await expect(workspace).toHaveCount(0);
    const resumeDraft = page.getByRole('button', { name: 'Resume draft · Scale Card 0001', exact: true });
    // The rail scrolls horizontally behind the Guide and This browser chips; the draft chip must be reachable.
    await resumeDraft.scrollIntoViewIfNeeded();
    await expect(resumeDraft).toBeInViewport();
    await resumeDraft.click();
    await expect(workspace).toHaveAttribute('data-editing', 'true');
    await page.locator('[data-field-element-id="scale-template-title"]').tap();
    await expect(titleInput).toHaveValue('Draft Mobile Artifact');
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Back to Set', exact: true }).focus();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog', { name: 'Discard unsaved card changes?' })).toBeVisible();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
    await expect(titleInput).toHaveValue('Draft Mobile Artifact');
    await page.getByRole('navigation', { name: 'CardForge zones', exact: true }).getByRole('link', { name: 'Library', exact: true }).click();
    await expect(page.getByRole('alertdialog', { name: 'Discard unsaved card changes?' })).toContainText('Scale Card 0001');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing', exact: true }).click();
    await expect(titleInput).toHaveValue('Draft Mobile Artifact');

    expect(await workspace.evaluate((element) => {
      const stage = element.querySelector('[data-desk-artifact-stage]')?.getBoundingClientRect();
      const inspector = element.querySelector('[aria-label="Card field inspector"]')?.getBoundingClientRect();
      const controls = element.querySelector('[aria-label="Focused Card tools"]')?.getBoundingClientRect();
      return Boolean(
        stage
        && inspector
        && controls
        && inspector.top >= stage.bottom - 1
        && controls.top >= inspector.bottom - 1
        && controls.right <= innerWidth + 1
        && document.documentElement.scrollWidth <= innerWidth + 2
      );
    })).toBe(true);

    await workspace.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.getByRole('alertdialog', { name: 'Discard unsaved card changes?' })).toContainText('Scale Card 0001');
    await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(workspace).toHaveAttribute('data-editing', 'false');
    await expect(sceneCard(page, 'focus')).toContainText('Scale Card 0001');

    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    await page.locator('[data-field-element-id="scale-template-title"]').tap();
    await page.getByRole('textbox', { name: 'Card Name', exact: true }).fill('Saved Mobile Artifact');
    await workspace.getByRole('button', { name: 'Save & Done', exact: true }).click();
    await expect(workspace).toHaveAttribute('data-editing', 'false');
    await expect(sceneCard(page, 'focus')).toContainText('Saved Mobile Artifact');

    await test.info().attach('mobile-artifact-direct-edit', {
      body: await page.screenshot(),
      contentType: 'image/png',
    });

    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    await page.locator('[data-field-element-id="scale-template-title"]').tap();
    await page.getByRole('textbox', { name: 'Card Name', exact: true }).fill('Uncommitted navigation draft');
    await page.getByRole('navigation', { name: 'CardForge zones', exact: true }).getByRole('link', { name: 'Library', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes', exact: true }).click();
    await expect(page.getByRole('region', { name: 'CardForge Library', exact: true })).toBeVisible();
    await page.getByText('100 Card Scale Set', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Open 100 Card Scale Set', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit Saved Mobile Artifact', exact: true })).toBeVisible();
  });
  test('recovers a retained card draft when its Set is removed from the device', async ({ page }) => {
    await seedGuestScaleWorkspace(page, 100, { cardLimit: 5, exportSample: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/account', { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await openScaleSet(page, 100);
    const card = page.locator('button[data-artifact-id="scale-card-1"]');
    await card.focus();
    await card.press('Enter');
    await page.locator('[data-desk-context-rail]').getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('button', { name: 'All fields', exact: true }).click();
    await page.getByRole('textbox', { name: 'Card Name', exact: true }).fill('Recoverable card draft');
    await page.goBack();
    await expect(page.locator('[data-focused-artifact-workspace]')).toHaveCount(0);
    await page.goBack();
    await page.getByRole('button', { name: 'Actions for 100 Card Scale Set', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete selected copies', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Resume draft · Scale Card 0001', exact: true }).click();
    const workspace = page.locator('[data-focused-artifact-workspace]');
    await expect(workspace).toHaveAttribute('data-editing', 'true');
    await workspace.getByRole('button', { name: 'All fields', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Card Name', exact: true })).toHaveValue('Recoverable card draft');
    await workspace.getByRole('button', { name: 'Save & Done', exact: true }).click();
    await expect(page.getByText('Card was not updated', { exact: true })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Card Name', exact: true })).toHaveValue('Recoverable card draft');
  });

});
