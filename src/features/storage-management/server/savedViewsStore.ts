import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { isSupabaseUniqueViolation } from '@/infrastructure/database/supabaseErrors';

import {
  applySavedViewsOperation,
  readSavedViewsDocument,
  type SavedView,
  type SavedViewsOperation,
} from '../model/savedViews';

/** Why a saved-views call did not go through, in the app's boundary terms. */
export class SavedViewsStoreError extends Error {
  constructor(message: string, readonly kind: 'unavailable' | 'invalid' | 'conflict' | 'limit') {
    super(message);
    this.name = 'SavedViewsStoreError';
  }
}

export interface AccountSavedViews {
  ownerUserId: string;
  views: SavedView[];
  revision: number;
}

const TABLE = 'cardforge_saved_views';
const ATTEMPTS = 3;

const requireStore = () => {
  const client = getSupabaseServerClient();
  if (!client) throw new SavedViewsStoreError('Saved views are unavailable right now.', 'unavailable');
  return client;
};

/** Reads the caller's own list; an account with none yet has an empty list at revision 0. */
export const readAccountSavedViews = async (ownerUserId: string): Promise<AccountSavedViews> => {
  const { data, error } = await requireStore()
    .from(TABLE)
    .select('views, revision')
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (error) {
    console.error('Failed to read saved views:', error);
    throw new SavedViewsStoreError('Saved views are unavailable right now.', 'unavailable');
  }
  if (!data) return { ownerUserId, views: [], revision: 0 };
  const document = readSavedViewsDocument({ views: (data as { views: unknown }).views });
  if (!document) throw new SavedViewsStoreError('Saved views could not be read. Nothing was changed.', 'unavailable');
  return { ownerUserId, views: document.views, revision: (data as { revision: number }).revision };
};

/**
 * Applies one change with compare-and-swap, so changes from two tabs or two
 * computers both land. Retries a few times when another write got there first.
 */
export const applyAccountSavedViewsOperation = async (
  ownerUserId: string,
  operation: SavedViewsOperation,
): Promise<AccountSavedViews> => {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const current = await readAccountSavedViews(ownerUserId);
    const next = applySavedViewsOperation(current.views, operation);
    if (next === 'limit') throw new SavedViewsStoreError('You have reached the most saved views one account can keep. Delete one first.', 'limit');
    if (next === null) throw new SavedViewsStoreError('That change does not apply. Another view may already use the name.', 'invalid');
    const store = requireStore();
    if (current.revision === 0) {
      const { error } = await store.from(TABLE).insert({ owner_user_id: ownerUserId, views: next, revision: 1 });
      if (!error) return { ownerUserId, views: next, revision: 1 };
      if (isSupabaseUniqueViolation(error)) continue;
      console.error('Failed to create saved views:', error);
      throw new SavedViewsStoreError('Saved views are unavailable right now.', 'unavailable');
    }
    const { data, error } = await store.from(TABLE)
      .update({ views: next, revision: current.revision + 1 })
      .eq('owner_user_id', ownerUserId)
      .eq('revision', current.revision)
      .select('revision')
      .maybeSingle();
    if (error) {
      console.error('Failed to update saved views:', error);
      throw new SavedViewsStoreError('Saved views are unavailable right now.', 'unavailable');
    }
    if (data) return { ownerUserId, views: next, revision: current.revision + 1 };
  }
  throw new SavedViewsStoreError('Saved views changed somewhere else at the same time. Try again.', 'conflict');
};
