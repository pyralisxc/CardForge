import type { AccountLibraryItem, AccountLibraryKind, AccountLibrarySource } from './accountLibrary';

/**
 * The one My work search and filter, shared by the Desk and the Library.
 * Shared/Pipeline keeps its own server-side filtering (publishing tags, featured first).
 */
export interface MyWorkFilter {
  query: string;
  /** Object kinds to keep; the Desk shows only work kinds and passes none. */
  kinds?: readonly AccountLibraryKind[];
  sources: readonly AccountLibrarySource[];
  types: readonly string[];
  tags: readonly string[];
  tagMatch: 'any' | 'all';
}

export const normalizeMyWorkQuery = (query: string): string => query.trim().toLocaleLowerCase();

/** Text search covers the name, details, every Location, the type and the tags. */
export const matchesMyWorkQuery = (item: AccountLibraryItem, normalizedQuery: string): boolean => (
  !normalizedQuery || [
    item.name,
    ...item.details,
    ...item.locations.map((location) => location.label),
    item.organization.type ?? '',
    ...item.organization.tags,
  ].join(' ').toLocaleLowerCase().includes(normalizedQuery)
);

export const matchesMyWorkSources = (item: AccountLibraryItem, sources: readonly AccountLibrarySource[]): boolean => (
  sources.length === 0 || item.locations.some((location) => sources.includes(location.source))
);

export const matchesMyWorkTypes = (item: AccountLibraryItem, types: readonly string[]): boolean => (
  types.length === 0 || (item.organization.type !== null && types.includes(item.organization.type))
);

export const matchesMyWorkTags = (item: AccountLibraryItem, tags: readonly string[], match: 'any' | 'all'): boolean => {
  if (tags.length === 0) return true;
  const itemTags = new Set(item.organization.tags);
  return match === 'all' ? tags.every((tag) => itemTags.has(tag)) : tags.some((tag) => itemTags.has(tag));
};

export const matchesMyWorkFilter = (item: AccountLibraryItem, filter: MyWorkFilter): boolean => (
  (!filter.kinds?.length || filter.kinds.includes(item.kind))
  && matchesMyWorkSources(item, filter.sources)
  && matchesMyWorkTypes(item, filter.types)
  && matchesMyWorkTags(item, filter.tags, filter.tagMatch)
  && matchesMyWorkQuery(item, normalizeMyWorkQuery(filter.query))
);

/** A chosen filter stays visible (at 0) after its last item loses it, so it can be seen and cleared. */
export function withChosenFacets<Id extends string>(facets: readonly { id: Id; label: string; count: number }[], chosen: readonly Id[]): { id: Id; label: string; count: number }[] {
  const known = new Set<string>(facets.map((facet) => facet.id));
  return [...facets, ...[...new Set(chosen)].filter((id) => !known.has(id)).map((id) => ({ id, label: id, count: 0 }))];
}
