import { getBrowserProjectAssetKeyPrefix } from '../persistence/contentAddressedBrowserAssets';
import { BROWSER_STORAGE_OBJECT_STORE, openBrowserStorageDatabase } from '../persistence/indexedDbStorage';
import { getProjectPersistenceScope } from '../persistence/projectPersistenceScope';

/** Every IndexedDB key one account scope owns: workspace and recovery copies, asset catalogs, artwork. */
export const getAccountDeviceKeyPrefixes = (scope: string): string[] => [
  `project-workspace:${scope}:`,
  `project-assets:${scope}:`,
  getBrowserProjectAssetKeyPrefix(scope),
];

/**
 * Removes one signed-in account's CardForge data from this browser and returns how many
 * records were deleted. Destructive and not undoable. It only ever touches the named
 * account scope that is also the active one, never guest or another account, and never
 * shared preferences, linked folders, Google Drive or downloaded files. Callers must
 * have shown the person what is lost; this function does not ask.
 */
export const clearAccountDeviceData = async (scope: string): Promise<number> => {
  if (!scope.startsWith('account:') || scope.length <= 'account:'.length) {
    throw new Error('Only a signed-in account workspace can be cleared from this device.');
  }
  if (getProjectPersistenceScope() !== scope) {
    throw new Error('The account changed. Reopen the account you want to clear and try again.');
  }
  const prefixes = getAccountDeviceKeyPrefixes(scope);
  const database = await openBrowserStorageDatabase();
  return await new Promise<number>((resolve, reject) => {
    const transaction = database.transaction(BROWSER_STORAGE_OBJECT_STORE, 'readwrite');
    const store = transaction.objectStore(BROWSER_STORAGE_OBJECT_STORE);
    let removed = 0;
    const cursorRequest = store.openKeyCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const key = cursor.key;
      if (typeof key === 'string' && prefixes.some((prefix) => key.startsWith(prefix))) {
        store.delete(key);
        removed += 1;
      }
      cursor.continue();
    };
    cursorRequest.onerror = () => reject(cursorRequest.error ?? new Error('Unable to read browser storage.'));
    transaction.oncomplete = () => { database.close(); resolve(removed); };
    transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Unable to clear browser storage.')); };
    transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('Clearing browser storage was aborted. Nothing was removed.')); };
  });
};
