import type { AccountLibraryItem } from './accountLibrary';

/**
 * Recent: Sets this browser opened lately, newest first. It lives in the
 * browser on purpose; it records where you were, not what you own.
 */
export interface RecentWorkEntry {
  /** The Library item's id, which already names where it is saved (this device, Drive, a folder). */
  itemId: string;
  openedAt: string;
}

export const RECENT_WORK_MAX = 20;

export const normalizeRecentWork = (value: unknown): RecentWorkEntry[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const { itemId, openedAt } = entry as Record<string, unknown>;
    if (typeof itemId !== 'string' || !itemId || typeof openedAt !== 'string' || seen.has(itemId)) return [];
    seen.add(itemId);
    return [{ itemId, openedAt }];
  }).slice(0, RECENT_WORK_MAX);
};

export const recordRecentWork = (current: unknown, itemId: string, openedAt: string): RecentWorkEntry[] => [
  { itemId, openedAt },
  ...normalizeRecentWork(current).filter((entry) => entry.itemId !== itemId),
].slice(0, RECENT_WORK_MAX);

/** Recent Sets that are still in reach, newest first. Ones out of reach stay recorded until something newer pushes them out. */
export const resolveRecentWork = (entries: readonly RecentWorkEntry[], items: readonly AccountLibraryItem[]): AccountLibraryItem[] => {
  const byId = new Map(items.map((item) => [item.id, item]));
  return entries.flatMap((entry) => {
    const item = byId.get(entry.itemId);
    return item && item.kind === 'set' ? [item] : [];
  });
};
