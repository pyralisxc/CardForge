import { beforeEach, describe, expect, it, vi } from 'vitest';

// A tiny in-memory stand-in for the one table, enough to show that two writers never overwrite each other.
const db = vi.hoisted(() => ({
  row: null as null | { views: unknown[]; revision: number },
  /** Simulates another tab writing between this call's read and its write. */
  raceOnce: null as null | (() => void),
}));
vi.mock('@/infrastructure/database/supabaseServer', () => ({
  getSupabaseServerClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.row ? structuredClone(db.row) : null, error: null }) }) }),
      insert: async (value: { views: unknown[]; revision: number }) => {
        if (db.row) return { error: { code: '23505' } };
        db.row = { views: value.views, revision: value.revision };
        return { error: null };
      },
      update: (value: { views: unknown[]; revision: number }) => ({
        eq: () => ({ eq: (_column: string, revision: number) => ({ select: () => ({ maybeSingle: async () => {
          if (db.raceOnce) { const race = db.raceOnce; db.raceOnce = null; race(); }
          if (!db.row || db.row.revision !== revision) return { data: null, error: null };
          db.row = { views: value.views, revision: value.revision };
          return { data: { revision: value.revision }, error: null };
        } }) }) }),
      }),
    }),
  }),
}));

import { applyAccountSavedViewsOperation } from '@/features/storage-management/server';

const view = (id: string, name: string) => ({ id, name, scope: 'personal' as const, sharedType: 'all', kinds: [], sources: [], types: [], tags: [], tagMatch: 'any' as const, sort: 'recent' as const, updatesOnly: false });

describe('account saved views', () => {
  beforeEach(() => { db.row = null; db.raceOnce = null; });

  it('keeps both changes when another tab saves at the same moment', async () => {
    await applyAccountSavedViewsOperation('user_1', { kind: 'add', view: view('a', 'Fantasy') });
    db.raceOnce = () => { db.row = { views: [...db.row!.views, view('b', 'Playtest')], revision: db.row!.revision + 1 }; };
    const result = await applyAccountSavedViewsOperation('user_1', { kind: 'add', view: view('c', 'Sci-fi') });
    expect(result.views.map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
    expect(result.revision).toBe(3);
  });
});

const auth = vi.hoisted(() => ({ accountUserId: 'user_1' as string | null }));
vi.mock('@/features/account/server', () => ({
  getCurrentCardforgeEntitlement: async () => ({ isSignedIn: Boolean(auth.accountUserId), accountUserId: auth.accountUserId }),
}));

describe('the saved-views route', () => {
  beforeEach(() => { db.row = null; db.raceOnce = null; auth.accountUserId = 'user_1'; });
  const post = async (body: unknown) => {
    const { POST } = await import('@/app/api/account/saved-views/route');
    return POST(new Request('https://preview.test/api/account/saved-views', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
  };

  it('never writes into an account the tab was not showing', async () => {
    const response = await post({ expectedOwnerId: 'user_2', operation: { kind: 'add', view: view('a', 'Fantasy') } });
    expect(response.status).toBe(409);
    expect(db.row).toBeNull();
  });

  it('asks a signed-out caller to sign in', async () => {
    auth.accountUserId = null;
    expect((await post({ expectedOwnerId: 'user_1', operation: { kind: 'remove', id: 'a' } })).status).toBe(401);
  });
});
