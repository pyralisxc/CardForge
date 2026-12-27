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
