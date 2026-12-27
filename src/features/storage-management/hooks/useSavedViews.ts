"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { readProjectPreferenceSafely, updateProjectPreference } from '@/features/project/client/persistence-preferences';
import type { ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';

import {
  applySavedViewsOperation,
  cleanSavedViewName,
  mergeLegacySavedViews,
  readSavedViewsDocument,
  type SavedView,
  type SavedViewsDocument,
  type SavedViewsOperation,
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
export const loadBrowserSavedViews = async (scope: ProjectPersistenceScope): Promise<SavedViewsDocument | null> => {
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

const CARRIED_KEY = 'saved-views-carried:v1';
const ACCOUNT_ROUTE = '/api/account/saved-views';
const CHANGED_EVENT = 'cardforge:saved-views-changed';

/** The account a scope belongs to, or null for guests and local work (those keep views in this browser). */
export const getSavedViewsAccountOwner = (scope: ProjectPersistenceScope): string | null => (
  scope.startsWith('account:') ? decodeURIComponent(scope.slice('account:'.length)) : null
);

type AccountResult = { ok: true; views: SavedView[] } | { ok: false; limit?: boolean };

const readAccountResult = async (response: Response, ownerId: string): Promise<AccountResult> => {
  if (response.status === 413) return { ok: false, limit: true };
  if (!response.ok) return { ok: false };
  const payload = await response.json() as { ownerUserId?: unknown; views?: unknown };
  // A list for another account (a tab left behind after switching) is never shown or kept.
  if (payload.ownerUserId !== ownerId) return { ok: false };
  const document = readSavedViewsDocument({ views: payload.views });
  return document ? { ok: true, views: document.views } : { ok: false };
};

const fetchAccountViews = async (ownerId: string): Promise<AccountResult> => (
  readAccountResult(await fetch(ACCOUNT_ROUTE, { cache: 'no-store' }), ownerId)
);

const sendAccountOperation = async (ownerId: string, operation: SavedViewsOperation): Promise<AccountResult> => (
  readAccountResult(await fetch(ACCOUNT_ROUTE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedOwnerId: ownerId, operation }),
  }), ownerId)
);

/**
 * Carries this browser's lists into the account the first time it signs in here.
 * The account-scope list is marked as carried (in this browser) only after the
 * account confirms the write; the guest list follows the guest work into this
 * account and is cleared only when it has not changed since it was read.
 * Nothing is trimmed: a list that would go over the limit stays where it is.
 */
export const carryBrowserSavedViews = async (scope: ProjectPersistenceScope, ownerId: string): Promise<{ limit: boolean }> => {
  let limit = false;
  const carried = await readProjectPreferenceSafely<unknown>(`${CARRIED_KEY}:${scope}`);
  if (carried.kind === 'missing' || (carried.kind === 'available' && carried.value !== ownerId)) {
    const browser = await loadBrowserSavedViews(scope);
    if (browser) {
      const result = browser.views.length ? await sendAccountOperation(ownerId, { kind: 'import', views: browser.views }) : { ok: true as const, views: [] };
      if (result.ok) await updateProjectPreference<unknown>(`${CARRIED_KEY}:${scope}`, () => ownerId);
      else if (result.limit) limit = true;
    }
  }
  const guest = await loadBrowserSavedViews('guest');
  if (guest?.views.length) {
    const result = await sendAccountOperation(ownerId, { kind: 'import', views: guest.views });
    if (result.ok) {
      const read = JSON.stringify(guest.views);
      await updateProjectPreference<unknown>(`${SAVED_VIEWS_KEY}:guest`, (existing) => {
        const document = readSavedViewsDocument(existing);
        return document && JSON.stringify(document.views) === read ? { version: 1, views: [] } satisfies SavedViewsDocument : existing;
      });
    } else if (result.limit) limit = true;
  }
  return { limit };
};

/**
 * One saved-views list for the Desk and the Library. Signed-in accounts keep it
 * in the account, so it shows on every computer; guests and local work keep it
 * in this browser.
 */
export function useSavedViews(scope: ProjectPersistenceScope, enabled = true) {
  const key = `${SAVED_VIEWS_KEY}:${scope}`;
  const ownerId = getSavedViewsAccountOwner(scope);
  const scopeEpoch = useRef({ scope, epoch: 0 });
  if (scopeEpoch.current.scope !== scope) scopeEpoch.current = { scope, epoch: scopeEpoch.current.epoch + 1 };
  const token = `${key}:${scopeEpoch.current.epoch}`;
  const activeToken = useRef(token);
  activeToken.current = token;
  const [views, setViews] = useState<SavedView[]>([]);
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [limitReached, setLimitReached] = useState(false);
  const [refreshEpoch, setRefreshEpoch] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setUnavailable(false);
    if (!enabled) { setReadyKey(null); setViews([]); return () => { cancelled = true; }; }
    const load = async (): Promise<SavedView[] | null> => {
      if (!ownerId) return (await loadBrowserSavedViews(scope))?.views ?? null;
      const first = await fetchAccountViews(ownerId);
      if (!first.ok) return null;
      const carried = await carryBrowserSavedViews(scope, ownerId);
      if (!cancelled) setLimitReached(carried.limit);
      const latest = await fetchAccountViews(ownerId);
      return latest.ok ? latest.views : first.views;
    };
    void load().then((loaded) => {
      if (cancelled) return;
      if (!loaded) { setUnavailable(true); setReadyKey(null); setViews([]); return; }
      setViews(loaded);
      setReadyKey(token);
    }).catch(() => { if (!cancelled) { setUnavailable(true); setReadyKey(null); setViews([]); } });
    return () => { cancelled = true; };
  }, [enabled, ownerId, refreshEpoch, scope, token]);

  // Another computer's changes show when you come back to this window; another
  // part of this page (the Desk or the Library) tells the rest when it changes the list.
  useEffect(() => {
    if (!enabled) return undefined;
    const refresh = () => setRefreshEpoch((value) => value + 1);
    const onChanged = (event: Event) => { if ((event as CustomEvent<string>).detail === key) refresh(); };
    window.addEventListener(CHANGED_EVENT, onChanged);
    if (ownerId) window.addEventListener('focus', refresh);
    return () => { window.removeEventListener(CHANGED_EVENT, onChanged); window.removeEventListener('focus', refresh); };
  }, [enabled, key, ownerId]);

  const ready = enabled && readyKey === token;

  const change = useCallback(async (operation: SavedViewsOperation): Promise<boolean> => {
    if (!ready || activeToken.current !== token) return false;
    try {
      if (ownerId) {
        const result = await sendAccountOperation(ownerId, operation);
        if (activeToken.current !== token || !result.ok) return false;
        setViews(result.views);
      } else {
        let applied = true;
        const stored = await updateProjectPreference<unknown>(key, (current) => {
          const document = readSavedViewsDocument(current);
          if (!document) throw new Error('Saved views are unavailable');
          const next = applySavedViewsOperation(document.views, operation);
          if (!next || next === 'limit') { applied = false; return current; }
          return { version: 1, views: next } satisfies SavedViewsDocument;
        });
        if (activeToken.current !== token) return false;
        const document = readSavedViewsDocument(stored);
        if (document) setViews(document.views);
        if (!applied) return false;
      }
      window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: key }));
      return true;
    } catch {
      return false;
    }
  }, [key, ownerId, ready, token]);

  const save = useCallback(async (view: Omit<SavedView, 'id'>) => {
    const name = cleanSavedViewName(view.name);
    if (!name) return false;
    return change({ kind: 'add', view: { ...view, name, id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${name}` } });
  }, [change]);
  const remove = useCallback((id: string) => change({ kind: 'remove', id }), [change]);
  const rename = useCallback((id: string, name: string) => change({ kind: 'rename', id, name }), [change]);
  const renameTag = useCallback((from: string, to: string) => change({ kind: 'rename-tag', from, to }), [change]);

  return useMemo(() => ({
    views: ready ? views : [], ready, unavailable, limitReached, save, remove, rename, renameTag,
  }), [limitReached, ready, remove, rename, renameTag, save, unavailable, views]);
}
