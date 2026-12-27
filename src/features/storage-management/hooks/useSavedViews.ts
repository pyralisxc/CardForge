"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readProjectPreferenceSafely, updateProjectPreference } from '@/features/project/client/persistence-preferences';
import type { ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';

import {
  cleanSavedViewName,
  mergeLegacySavedViews,
  readSavedViewsDocument,
  removeSavedView,
  renameSavedView,
  upsertSavedView,
  type SavedView,
  type SavedViewsDocument,
} from '../model/savedViews';

export const SAVED_VIEWS_KEY = 'saved-views:v1';
const LEGACY_DESK_KEY = 'desk-view-preferences:v1';
const LEGACY_LIBRARY_KEY = 'library-views:v1';

const legacyReadable = (value: unknown) => value === null || (
  typeof value === 'object' && !Array.isArray(value)
  && ((value as { saved?: unknown }).saved === undefined || Array.isArray((value as { saved?: unknown }).saved))
);

/**
 * Reads the one saved-views list for this account scope. The first read carries
 * the Desk's and the Library's older lists into it; the older keys stay untouched.
 * Returns null when anything needed cannot be read, so nothing is overwritten.
 */
const loadSavedViews = async (scope: ProjectPersistenceScope): Promise<SavedViewsDocument | null> => {
  const key = `${SAVED_VIEWS_KEY}:${scope}`;
  const current = await readProjectPreferenceSafely<unknown>(key);
  if (current.kind === 'unavailable') return null;
  if (current.kind === 'available' && current.value !== null) return readSavedViewsDocument(current.value);
  const [desk, library] = await Promise.all([
    readProjectPreferenceSafely<unknown>(`${LEGACY_DESK_KEY}:${scope}`),
    readProjectPreferenceSafely<unknown>(`${LEGACY_LIBRARY_KEY}:${scope}`),
  ]);
  if (desk.kind === 'unavailable' || library.kind === 'unavailable') return null;
  const deskValue = desk.kind === 'available' ? desk.value : null;
  const libraryValue = library.kind === 'available' ? library.value : null;
  if (!legacyReadable(deskValue) || !legacyReadable(libraryValue)) return null;
  const merged = mergeLegacySavedViews({ desk: deskValue, library: libraryValue });
  const stored = await updateProjectPreference<unknown>(key, (existing) => existing ?? { version: 1, views: merged });
  return readSavedViewsDocument(stored);
};

/** One saved-views list for the Desk and the Library, kept per account scope in this browser. */
export function useSavedViews(scope: ProjectPersistenceScope, enabled = true) {
  const key = `${SAVED_VIEWS_KEY}:${scope}`;
  const scopeEpoch = useRef({ scope, epoch: 0 });
  if (scopeEpoch.current.scope !== scope) scopeEpoch.current = { scope, epoch: scopeEpoch.current.epoch + 1 };
  const token = `${key}:${scopeEpoch.current.epoch}`;
  const activeToken = useRef(token);
  activeToken.current = token;
  const [views, setViews] = useState<SavedView[]>([]);
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReadyKey(null);
    setViews([]);
    setUnavailable(false);
    if (!enabled) return () => { cancelled = true; };
    void loadSavedViews(scope).then((document) => {
      if (cancelled) return;
      if (!document) { setUnavailable(true); return; }
      setViews(document.views);
      setReadyKey(token);
    }).catch(() => { if (!cancelled) setUnavailable(true); });
    return () => { cancelled = true; };
  }, [enabled, scope, token]);

  const ready = enabled && readyKey === token;

  const change = useCallback(async (apply: (views: SavedView[]) => SavedView[] | null): Promise<boolean> => {
    if (!ready || activeToken.current !== token) return false;
    try {
      let applied = true;
      const stored = await updateProjectPreference<unknown>(key, (current) => {
        const document = readSavedViewsDocument(current);
        if (!document) throw new Error('Saved views are unavailable');
        const next = apply(document.views);
        if (!next) { applied = false; return current; }
        return { version: 1, views: next } satisfies SavedViewsDocument;
      });
      if (activeToken.current !== token) return false;
      const document = readSavedViewsDocument(stored);
      if (document) setViews(document.views);
      return applied;
    } catch {
      return false;
    }
  }, [key, ready, token]);

  const save = useCallback(async (view: Omit<SavedView, 'id'>) => {
    const name = cleanSavedViewName(view.name);
    if (!name) return false;
    return change((current) => upsertSavedView(current, {
      ...view,
      name,
      id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${name}`,
    }));
  }, [change]);
  const remove = useCallback((id: string) => change((current) => removeSavedView(current, id)), [change]);
  const rename = useCallback((id: string, name: string) => change((current) => renameSavedView(current, id, name)), [change]);

  return useMemo(() => ({ views: ready ? views : [], ready, unavailable, save, remove, rename }), [ready, remove, rename, save, unavailable, views]);
}
