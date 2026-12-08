import 'fake-indexeddb/auto';

import { beforeEach, expect, it, vi } from 'vitest';
import { adoptGuestWorkspaceForAccount } from '@/features/project/client/persistence-workspace';
import { BROWSER_STORAGE_DATABASE } from '@/features/project/client/persistence-storage';
import { hydrateProjectWorkspaceForScope, persistProjectWorkspaceNow, useProjectStore } from '@/features/project/store/workspaceStore';

const deleteDatabase = () => new Promise<void>((resolve, reject) => {
  const request = indexedDB.deleteDatabase(BROWSER_STORAGE_DATABASE);
  request.onsuccess = () => resolve();
  request.onerror = () => reject(request.error);
});

beforeEach(async () => {
  vi.stubGlobal('navigator', { locks: { request: async (_key: string, run: () => Promise<unknown>) => await run() } });
  await deleteDatabase();
});

const saveSetInScope = async (scope: 'guest' | 'account:returning-hydration', name: string) => {
  await hydrateProjectWorkspaceForScope(scope);
  const id = useProjectStore.getState().createCardSet(name);
  await persistProjectWorkspaceNow();
  return id;
};

it('keeps a returning account readable after guest work merges into it', async () => {
  const accountSetId = await saveSetInScope('account:returning-hydration', 'Account Set');
  const guestSetId = await saveSetInScope('guest', 'Guest Set');

  await expect(adoptGuestWorkspaceForAccount('account:returning-hydration')).resolves.toBe(true);

  // Re-read through the real store hydration, as the next page load does.
  useProjectStore.setState({ cardSets: [] });
  await hydrateProjectWorkspaceForScope('account:returning-hydration');
  const ids = useProjectStore.getState().cardSets.map((set) => set.id);
  expect(ids).toContain(accountSetId);
  expect(ids).toContain(guestSetId);

  // A second sign-in must stay able to read the account workspace it just wrote.
  await saveSetInScope('guest', 'Second Guest Set');
  await expect(adoptGuestWorkspaceForAccount('account:returning-hydration')).resolves.toBe(true);
});
