import { describe, expect, it } from 'vitest';

import {
  applySavedViewsOperation,
  importSavedViews,
  renameTagInSavedViews,
  SAVED_VIEWS_MAX,
  mergeLegacySavedViews,
  readSavedViewsDocument,
  renameSavedView,
  upsertSavedView,
  type SavedView,
} from '@/features/storage-management/model/savedViews';

const view = (overrides: Partial<SavedView>): SavedView => ({
  id: 'v', name: 'Fantasy', scope: 'personal', sharedType: 'all', kinds: [], sources: [], types: [], tags: ['fantasy'],
  tagMatch: 'any', updatesOnly: false, sort: 'recent', ...overrides,
});

describe('one saved-views list for the Desk and the Library', () => {
  it('carries both older lists into one without dropping a view', () => {
    const merged = mergeLegacySavedViews({
      desk: { query: '', views: ['my-work'], saved: [
        { id: 'd1', name: 'Fantasy', views: ['my-work', 'campaigns'], types: [], tags: ['fantasy'], sources: [], tagMatch: 'any' },
        { id: 'd2', name: 'Playtest', views: ['my-work'], types: ['Game'], tags: [], sources: ['device'], tagMatch: 'all', updatesOnly: true, query: 'deck' },
      ] },
      library: { saved: [view({ id: 'l1', name: 'fantasy', kinds: ['set'], sort: 'name' }), view({ id: 'l2', name: 'Shared art', scope: 'pipeline', sharedType: 'templates' })] },
    });
    expect(merged.map((entry) => entry.name)).toEqual(['fantasy', 'Shared art', 'Fantasy (Desk)', 'Playtest']);
    expect(merged.find((entry) => entry.id === 'd1')).toMatchObject({ scope: 'personal', deskViews: ['my-work', 'campaigns'], tags: ['fantasy'] });
    expect(merged.find((entry) => entry.id === 'd2')).toMatchObject({ types: ['Game'], sources: ['device'], tagMatch: 'all', updatesOnly: true, query: 'deck' });
    expect(merged.find((entry) => entry.id === 'l2')).toMatchObject({ scope: 'pipeline', sharedType: 'templates' });
  });

  it('refuses to read an unreadable list so it is never overwritten', () => {
    expect(readSavedViewsDocument(null)).toEqual({ version: 1, views: [] });
    expect(readSavedViewsDocument('corrupt')).toBeNull();
    expect(readSavedViewsDocument({ views: 'nope' })).toBeNull();
    expect(readSavedViewsDocument({ version: 1, views: [{ name: '' }, view({ id: 'kept' })] })?.views.map((entry) => entry.id)).toEqual(['kept']);
  });

  it('replaces a same-named view in its scope and refuses a duplicate rename', () => {
    const views = [view({ id: 'a' }), view({ id: 'b', name: 'Playtest' }), view({ id: 'c', scope: 'pipeline' })];
    expect(upsertSavedView(views, view({ id: 'd', name: 'FANTASY' })).map((entry) => entry.id)).toEqual(['b', 'c', 'd']);
    expect(renameSavedView(views, 'b', 'fantasy')).toBeNull();
    expect(renameSavedView(views, 'c', 'Playtest')?.find((entry) => entry.id === 'c')?.name).toBe('Playtest');
  });
});

describe('saving a view from one place keeps a same-named view from the other place', () => {
  it('names the new view for its place instead of replacing', () => {
    const libraryView = view({ id: 'lib', name: 'Fantasy', kinds: ['template'], sort: 'name' });
    const deskView = view({ id: 'desk', name: 'Fantasy', deskViews: ['my-work'] });
    const after = upsertSavedView([libraryView], deskView);
    expect(after.map((entry) => [entry.id, entry.name])).toEqual([['lib', 'Fantasy'], ['desk', 'Fantasy (Desk)']]);
    // Saving it again on the Desk replaces the Desk's own copy, never the Library's.
    expect(upsertSavedView(after, view({ id: 'desk2', name: 'fantasy', deskViews: ['my-work'] })).map((entry) => entry.id)).toEqual(['lib', 'desk2']);
  });
});

describe('saved views follow the account', () => {
  it('carries a browser list in without dropping or duplicating a view', () => {
    const account = [view({ id: 'a', name: 'Fantasy', tags: ['fantasy'] })];
    const browser = [view({ id: 'a', name: 'Fantasy', tags: ['fantasy'] }), view({ id: 'b', name: 'Fantasy', tags: ['other'] }), view({ id: 'c', name: 'Playtest' })];
    const merged = importSavedViews(account, browser);
    expect(merged.map((entry) => [entry.id, entry.name])).toEqual([['a', 'Fantasy'], ['b', 'Fantasy (this browser)'], ['c', 'Playtest']]);
  });

  it('refuses a carry-over past the cap instead of trimming', () => {
    const full = Array.from({ length: SAVED_VIEWS_MAX }, (_, index) => view({ id: `v${index}`, name: `View ${index}` }));
    // The account takes what fits and the browser keeps its own copy of the rest.
    expect(importSavedViews(full, [view({ id: 'extra', name: 'Extra' })])).toHaveLength(SAVED_VIEWS_MAX);
    expect(applySavedViewsOperation(full, { kind: 'add', view: view({ id: 'extra', name: 'Extra' }) })).toBe('limit');
  });

  it('renames a tag in every view that uses it, like a label', () => {
    const renamed = renameTagInSavedViews([view({ id: 'a', tags: ['fantasy', 'wip'] }), view({ id: 'b', tags: ['other'] })], 'fantasy', 'Fantasy decks');
    expect(renamed.map((entry) => entry.tags)).toEqual([['Fantasy decks', 'wip'], ['other']]);
    const tagView = renameTagInSavedViews([view({ id: 'a', name: 'fantasy', tags: ['fantasy'] })], 'fantasy', 'Fantasy decks');
    expect(tagView[0]).toMatchObject({ name: 'Fantasy decks', tags: ['Fantasy decks'] });
  });
});
