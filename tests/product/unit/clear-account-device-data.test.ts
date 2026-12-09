import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it } from 'vitest';

import { getClearDevicePhrase } from '@/features/project/components/ClearThisDeviceControl';
import { clearAccountDeviceData } from '@/features/project/client/clearAccountDeviceData';
import { BROWSER_STORAGE_DATABASE, createIndexedDbStorage } from '@/features/project/client/persistence-storage';
import { setProjectPersistenceScope } from '@/features/project/persistence/projectPersistenceScope';
import { readStructuredBrowserValue, writeStructuredBrowserValue } from '@/features/project/persistence/structuredBrowserStorage';

const deleteDatabase = () => new Promise<void>((resolve, reject) => {
  const request = indexedDB.deleteDatabase(BROWSER_STORAGE_DATABASE);
  request.onsuccess = () => resolve();
  request.onerror = () => reject(request.error);
});

const A = 'account:user_a';
const B = 'account:user_b';

describe('clearing one account from this device', () => {
  beforeEach(async () => {
    await deleteDatabase();
    setProjectPersistenceScope(A);
    for (const scope of [A, B, 'guest']) {
      await createIndexedDbStorage(`project-workspace:${scope}`).setItem('workspace', `ws-${scope}`);
      await createIndexedDbStorage(`project-workspace:${scope}`).setItem('__recovery__:workspace', `rec-${scope}`);
      await createIndexedDbStorage(`project-assets:${scope}`).setItem('images', `assets-${scope}`);
      await writeStructuredBrowserValue(`project-content-asset:${encodeURIComponent(scope)}:${'a'.repeat(64)}`, new Blob(['x']));
    }
    await createIndexedDbStorage('project-preferences').setItem('theme', 'dark');
  });

  it('removes the active account workspace, recovery copies, catalogs and artwork only', async () => {
    expect(await clearAccountDeviceData(A)).toBe(4);
    expect(await createIndexedDbStorage(`project-workspace:${A}`).getItem('workspace')).toBeNull();
    expect(await createIndexedDbStorage(`project-workspace:${A}`).getItem('__recovery__:workspace')).toBeNull();
    expect(await createIndexedDbStorage(`project-assets:${A}`).getItem('images')).toBeNull();
    expect(await readStructuredBrowserValue(`project-content-asset:${encodeURIComponent(A)}:${'a'.repeat(64)}`)).toBeNull();
    for (const scope of [B, 'guest']) {
      expect(await createIndexedDbStorage(`project-workspace:${scope}`).getItem('workspace')).toBe(`ws-${scope}`);
      expect(await createIndexedDbStorage(`project-assets:${scope}`).getItem('images')).toBe(`assets-${scope}`);
      expect(await readStructuredBrowserValue(`project-content-asset:${encodeURIComponent(scope)}:${'a'.repeat(64)}`)).toBeInstanceOf(Blob);
    }
    expect(await createIndexedDbStorage('project-preferences').getItem('theme')).toBe('dark');
  });

  it('refuses guest, local and non-active scopes and removes nothing', async () => {
    await expect(clearAccountDeviceData('guest')).rejects.toThrow('signed-in account');
    await expect(clearAccountDeviceData('local')).rejects.toThrow('signed-in account');
    await expect(clearAccountDeviceData(B)).rejects.toThrow('account changed');
    expect(await createIndexedDbStorage(`project-workspace:${A}`).getItem('workspace')).toBe(`ws-${A}`);
    expect(await createIndexedDbStorage(`project-workspace:${B}`).getItem('workspace')).toBe(`ws-${B}`);
  });
});

describe('clear this device confirmation phrase', () => {
  it('names how many Sets have no backup so the person cannot confirm by habit', () => {
    expect(getClearDevicePhrase(0)).toBe('clear this device');
    expect(getClearDevicePhrase(1)).toBe('delete 1 set');
    expect(getClearDevicePhrase(3)).toBe('delete 3 sets');
  });
});
