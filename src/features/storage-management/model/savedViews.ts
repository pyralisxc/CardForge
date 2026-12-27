import type { AccountLibraryKind, AccountLibrarySource } from './accountLibrary';

/**
 * One saved view (a named search and filter) for the Desk and the Library.
 * Every view lives in one list. The Library applies any view to its place;
 * the Desk lists the views about your own work (scope `personal`).
 */
export type SavedViewScope = 'personal' | 'published' | 'pipeline';
export type SavedViewSort = 'recent' | 'name' | 'kind' | 'updates';
/** The Desk's own publication filter: your working Sets, campaigns, your published work. */
export const DESK_WORK_VIEW_IDS = ['my-work', 'campaigns', 'my-published'] as const;
export type DeskWorkViewId = typeof DESK_WORK_VIEW_IDS[number];

export interface SavedView {
  id: string;
  name: string;
  /** Saved only when the person chose to include the search text. */
  query?: string;
  scope: SavedViewScope;
  /** The Library's shared-type filter (`all` by default). */
  sharedType: string;
  kinds: AccountLibraryKind[];
  sources: AccountLibrarySource[];
  types: string[];
  tags: string[];
  tagMatch: 'any' | 'all';
  updatesOnly: boolean;
  sort: SavedViewSort;
  /** Desk publication filter saved with a view made on the Desk. */
  deskViews?: DeskWorkViewId[];
}

export interface SavedViewsDocument {
  version: 1;
  views: SavedView[];
}

export const SAVED_VIEW_NAME_MAX = 60;
const KINDS: readonly AccountLibraryKind[] = ['set', 'template', 'asset', 'working-draft', 'campaign', 'published-resource'];
const SOURCES: readonly AccountLibrarySource[] = ['device', 'google-drive', 'local-folder', 'assistant-draft', 'campaign', 'pipeline'];
const SORTS: readonly SavedViewSort[] = ['recent', 'name', 'kind', 'updates'];

const cleanText = (value: unknown, maximum: number): string | null => (
  typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ').slice(0, maximum) || null : null
);
export const cleanSavedViewName = (value: unknown): string | null => cleanText(value, SAVED_VIEW_NAME_MAX);
const strings = (value: unknown, maximum: number): string[] => Array.from(new Set(
  Array.isArray(value) ? value.map((entry) => cleanText(entry, maximum)).filter((entry): entry is string => Boolean(entry)) : [],
));
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T[] => strings(value, 40).filter((entry): entry is T => (allowed as readonly string[]).includes(entry));

/** Reads one saved view, or null when it cannot be read; never invents a name. */
export const normalizeSavedView = (value: unknown, fallbackId: string): SavedView | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const name = cleanText(item.name, SAVED_VIEW_NAME_MAX);
  if (!name) return null;
  const deskViews = oneOf(item.deskViews, DESK_WORK_VIEW_IDS);
  return {
    id: cleanText(item.id, 100) ?? fallbackId,
    name,
    ...(typeof item.query === 'string' ? { query: item.query.slice(0, 200) } : {}),
    scope: item.scope === 'published' || item.scope === 'pipeline' ? item.scope : 'personal',
    sharedType: cleanText(item.sharedType, 80) ?? 'all',
    kinds: oneOf(item.kinds, KINDS),
    sources: oneOf(item.sources, SOURCES),
    types: strings(item.types, 80),
    tags: strings(item.tags, 60),
    tagMatch: item.tagMatch === 'all' ? 'all' : 'any',
    updatesOnly: item.updatesOnly === true,
    sort: typeof item.sort === 'string' && (SORTS as readonly string[]).includes(item.sort) ? item.sort as SavedViewSort : 'recent',
    ...(deskViews.length ? { deskViews } : {}),
  };
};

/** Null means the stored list cannot be read safely; callers must not overwrite it. */
export const readSavedViewsDocument = (value: unknown): SavedViewsDocument | null => {
  if (value === null || value === undefined) return { version: 1, views: [] };
  if (typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.views)) return null;
  return { version: 1, views: record.views.flatMap((entry, index) => normalizeSavedView(entry, `view-${index}`) ?? []) };
};

const sameName = (left: string, right: string) => left.toLocaleLowerCase() === right.toLocaleLowerCase();

const madeOnDesk = (view: SavedView) => Boolean(view.deskViews?.length);

/**
 * Adds a view. Saving again under the same name in the same scope, from the same place,
 * replaces that view; a same-named view made in the other place is kept, and the new one
 * is named for its place (" (Desk)" or " (Library)") so neither is lost.
 */
export const upsertSavedView = (views: readonly SavedView[], view: SavedView): SavedView[] => {
  const clash = (candidate: SavedView, name: string) => candidate.scope === view.scope && sameName(candidate.name, name);
  const kept = views.filter((existing) => !(clash(existing, view.name) && madeOnDesk(existing) === madeOnDesk(view)));
  const otherPlace = kept.some((existing) => clash(existing, view.name));
  const name = otherPlace ? `${view.name} (${madeOnDesk(view) ? 'Desk' : 'Library'})`.slice(0, SAVED_VIEW_NAME_MAX) : view.name;
  return [...kept.filter((existing) => !(clash(existing, name) && madeOnDesk(existing) === madeOnDesk(view))), { ...view, name }];
};

export const removeSavedView = (views: readonly SavedView[], id: string): SavedView[] => views.filter((view) => view.id !== id);

export const renameSavedView = (views: readonly SavedView[], id: string, name: string): SavedView[] | null => {
  const clean = cleanText(name, SAVED_VIEW_NAME_MAX);
  const target = views.find((view) => view.id === id);
  if (!clean || !target) return null;
  if (views.some((view) => view.id !== id && view.scope === target.scope && sameName(view.name, clean))) return null;
  return views.map((view) => (view.id === id ? { ...view, name: clean } : view));
};

/**
 * Merges the two older lists (the Desk's and the Library's) into one, dropping nothing:
 * when both places saved a view with the same name, the Desk's keeps its name with " (Desk)".
 */
export const mergeLegacySavedViews = (input: { desk: unknown; library: unknown }): SavedView[] => {
  const library = Array.isArray((input.library as { saved?: unknown } | null)?.saved)
    ? ((input.library as { saved: unknown[] }).saved).flatMap((entry, index) => normalizeSavedView(entry, `library-${index}`) ?? [])
    : [];
  const deskSaved = Array.isArray((input.desk as { saved?: unknown } | null)?.saved) ? (input.desk as { saved: unknown[] }).saved : [];
  const desk = deskSaved.flatMap((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const view = normalizeSavedView({ ...record, deskViews: record.views, views: undefined, scope: 'personal' }, `desk-${index}`);
    return view ? [view] : [];
  });
  const merged = [...library];
  desk.forEach((view) => {
    const clash = merged.some((existing) => existing.scope === view.scope && sameName(existing.name, view.name));
    const named = clash ? { ...view, name: `${view.name} (Desk)`.slice(0, SAVED_VIEW_NAME_MAX) } : view;
    merged.push(merged.some((existing) => existing.id === named.id) ? { ...named, id: `desk-${named.id}` } : named);
  });
  return merged;
};

/** The most views one list holds; carrying lists together never trims to fit. */
export const SAVED_VIEWS_MAX = 100;

/** Renames a tag inside every view that filters on it, so the view keeps showing the same Sets. */
export const renameTagInSavedViews = (views: readonly SavedView[], from: string, to: string): SavedView[] => {
  const next = cleanText(to, 60);
  if (!next || from === next) return [...views];
  // A view made from the tag (named after it and showing only it) takes the new name too, like a Gmail label.
  const nameTaken = !sameName(from, next) && views.some((view) => sameName(view.name, next));
  return views.map((view) => {
    if (!view.tags.includes(from)) return view;
    const tags = Array.from(new Set(view.tags.map((tag) => (tag === from ? next : tag))));
    const madeFromTag = view.tags.length === 1 && !view.query && !view.kinds.length && !view.types.length && !view.sources.length && !view.deskViews?.length && sameName(view.name, from);
    return { ...view, tags, ...(madeFromTag && !nameTaken ? { name: next } : {}) };
  });
};

const sameFilter = (left: SavedView, right: SavedView) => JSON.stringify({ ...left, id: '', name: '' }) === JSON.stringify({ ...right, id: '', name: '' });

/**
 * Carries a browser's views into the account list. Nothing is dropped: a view
 * already there (same id, or same name and filter) is skipped, and a same-named
 * view with a different filter is kept as "<name> (this browser)".
 * Returns 'limit' instead of trimming when the result would be too long.
 */
/** True when this view is already in the list, by id or as the same named filter. */
export const isSavedViewCarried = (list: readonly SavedView[], view: SavedView): boolean => list.some((current) => (
  current.id === view.id || (current.scope === view.scope && sameName(current.name, view.name) && sameFilter(current, view))
));

/**
 * Adds another list's views without dropping any already here. Adds as many as
 * fit; the caller keeps its own copy of any that did not, so nothing is lost.
 */
export const importSavedViews = (existing: readonly SavedView[], incoming: readonly SavedView[]): SavedView[] => {
  const merged = [...existing];
  for (const view of incoming) {
    if (merged.length >= SAVED_VIEWS_MAX) break;
    if (isSavedViewCarried(merged, view)) continue;
    const clash = merged.some((current) => current.scope === view.scope && sameName(current.name, view.name));
    merged.push(clash ? { ...view, name: `${view.name} (this browser)`.slice(0, SAVED_VIEW_NAME_MAX) } : view);
  }
  return merged;
};

export type SavedViewsOperation =
  | { kind: 'add'; view: SavedView }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'remove'; id: string }
  | { kind: 'import'; views: SavedView[] }
  | { kind: 'rename-tag'; from: string; to: string };

/** Reads one operation from a request body, or null when it cannot be read. */
export const readSavedViewsOperation = (value: unknown): SavedViewsOperation | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  switch (item.kind) {
    case 'add': { const view = normalizeSavedView(item.view, ''); return view?.id ? { kind: 'add', view } : null; }
    case 'rename': return typeof item.id === 'string' && typeof item.name === 'string' ? { kind: 'rename', id: item.id, name: item.name } : null;
    case 'remove': return typeof item.id === 'string' ? { kind: 'remove', id: item.id } : null;
    case 'import': {
      if (!Array.isArray(item.views) || item.views.length > SAVED_VIEWS_MAX * 2) return null;
      const views = item.views.map((entry) => normalizeSavedView(entry, ''));
      return views.every((view): view is SavedView => Boolean(view?.id)) ? { kind: 'import', views } : null;
    }
    case 'rename-tag': return typeof item.from === 'string' && typeof item.to === 'string' && item.from.trim() ? { kind: 'rename-tag', from: item.from, to: item.to } : null;
    default: return null;
  }
};

/**
 * Applies one change to a list. Returns the new list, null when the change does
 * not apply (for example a name already in use), or 'limit' when the list would be too long.
 */
export const applySavedViewsOperation = (views: readonly SavedView[], operation: SavedViewsOperation): SavedView[] | null | 'limit' => {
  switch (operation.kind) {
    case 'add': {
      const next = upsertSavedView(views, operation.view);
      return next.length > SAVED_VIEWS_MAX ? 'limit' : next;
    }
    case 'rename': return renameSavedView(views, operation.id, operation.name);
    case 'remove': return removeSavedView(views, operation.id);
    case 'import': return importSavedViews(views, operation.views);
    case 'rename-tag': return renameTagInSavedViews(views, operation.from, operation.to);
  }
};

const DESK_VIEW_KINDS: Record<DeskWorkViewId, AccountLibraryKind[]> = {
  'my-work': ['set', 'working-draft'],
  campaigns: ['campaign'],
  'my-published': ['published-resource'],
};

/** The kinds of work a Desk-made view shows, for reading it in the Library. */
export const deskViewKinds = (view: Pick<SavedView, 'deskViews'>): AccountLibraryKind[] => (
  Array.from(new Set((view.deskViews ?? []).flatMap((id) => DESK_VIEW_KINDS[id])))
);

/** True when the current My work filters are exactly this view's (how the side panel shows which view is open). */
export const isSavedViewApplied = (view: SavedView, current: {
  query: string; kinds: readonly AccountLibraryKind[]; sources: readonly AccountLibrarySource[]; types: readonly string[];
  tags: readonly string[]; tagMatch: 'any' | 'all'; updatesOnly: boolean;
}): boolean => {
  const same = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every((entry) => right.includes(entry));
  const kinds = view.kinds.length ? view.kinds : deskViewKinds(view);
  return (view.query ?? '') === current.query && same(kinds, current.kinds) && same(view.sources, current.sources)
    && same(view.types, current.types) && same(view.tags, current.tags) && (view.tags.length < 2 || view.tagMatch === current.tagMatch)
    && view.updatesOnly === current.updatesOnly;
};

/** A name no view already uses: the name itself, then "Name 2", "Name 3" and so on. */
export const uniqueSavedViewName = (views: readonly SavedView[], name: string): string => {
  const base = cleanSavedViewName(name) ?? 'View';
  if (!views.some((view) => sameName(view.name, base))) return base;
  for (let index = 2; ; index += 1) {
    const candidate = `${base} ${index}`.slice(0, SAVED_VIEW_NAME_MAX);
    if (!views.some((view) => sameName(view.name, candidate))) return candidate;
  }
};
