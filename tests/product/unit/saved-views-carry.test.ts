import { beforeEach, describe, expect, it, vi } from 'vitest';

const prefs = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/features/project/client/persistence-preferences', () => ({
  readProjectPreferenceSafely: async (key: string) => (prefs.has(key) ? { kind: 'available', value: prefs.get(key) } : { kind: 'missing' }),
  updateProjectPreference: async (key: string, update: (current: unknown) => unknown) => {
    const next = update(prefs.has(key) ? prefs.get(key) : null);
    prefs.set(key, next);
    return next;
  },
}));

import { carryBrowserSavedViews } from '@/features/storage-management/hooks/useSavedViews';
import { importSavedViews, SAVED_VIEWS_MAX, type SavedView } from '@/features/storage-management/model/savedViews';

const view = (id: string, name: string): SavedView => ({ id, name, scope: 'personal', sharedType: 'all', kinds: [], sources: [], types: [], tags: [], tagMatch: 'any', sort: 'recent', updatesOnly: false });
let account: SavedView[] = [];
const respond = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

describe('carrying browser saved views into the account', () => {
  beforeEach(() => {
    prefs.clear();
    account = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      const operation = JSON.parse(String(init?.body)).operation as { views: SavedView[] };
      account = importSavedViews(account, operation.views);
      return respond({ ownerUserId: 'user_1', views: account, revision: 1 });
    });
  });

  it('copies guest and account lists in, keeps the browser lists, and marks each as carried', async () => {
    prefs.set('saved-views:v1:guest', { version: 1, views: [view('g', 'Guest view')] });
    prefs.set('saved-views:v1:account:user_1', { version: 1, views: [view('a', 'Laptop view')] });
    expect(await carryBrowserSavedViews('account:user_1', 'user_1')).toEqual({ limit: false });
    expect(account.map((entry) => entry.id)).toEqual(['a', 'g']);
    expect((prefs.get('saved-views:v1:guest') as { views: SavedView[] }).views).toHaveLength(1);
    expect(prefs.get('saved-views-carried:v1:guest')).toBe('user_1');
  });

  it('leaves a list unmarked, to try again, when the account had no room for all of it', async () => {
    account = Array.from({ length: SAVED_VIEWS_MAX }, (_, index) => view(`v${index}`, `View ${index}`));
    prefs.set('saved-views:v1:account:user_1', { version: 1, views: [view('extra', 'Extra')] });
    expect(await carryBrowserSavedViews('account:user_1', 'user_1')).toEqual({ limit: true });
    expect(prefs.has('saved-views-carried:v1:account:user_1')).toBe(false);
    expect((prefs.get('saved-views:v1:account:user_1') as { views: SavedView[] }).views.map((entry) => entry.id)).toEqual(['extra']);
  });
});
