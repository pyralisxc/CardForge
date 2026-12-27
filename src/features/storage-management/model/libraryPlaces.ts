import type { AccountLibraryItem } from './accountLibrary';
import { normalizeMyWorkQuery } from './myWorkFilter';

/** Artwork and fonts live under Uploads, not My work. */
export const isLibraryUpload = (item: Pick<AccountLibraryItem, 'kind'>): boolean => item.kind === 'asset';

/**
 * A Set's Design belongs inside its Set. My work lists it only when a search
 * finds it, and then says which Set it is in.
 */
export const belongsInMyWork = (item: Pick<AccountLibraryItem, 'kind' | 'designOf'>, query: string): boolean => (
  !isLibraryUpload(item) && (!item.designOf || normalizeMyWorkQuery(query) !== '')
);
