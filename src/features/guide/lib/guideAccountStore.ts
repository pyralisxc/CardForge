/**
 * The signed-in copy of Guide progress lives on the person's account (Clerk user metadata), so it follows
 * them to every browser and device. This is the provider's own per-user store: no CardForge table or route.
 * The value is learning state only. It is stored as one JSON string, so a write replaces it whole (the
 * provider deep-merges objects, which would bring back steps a Restart removed).
 *
 * The Guide reads the already-loaded Clerk client from the page instead of importing Clerk, so it works
 * the same where auth is not configured (no account copy at all) and keeps the Guide feature leaf-level.
 */
const METADATA_KEY = 'cardforgeGuide';
const WAIT_MS = 6000;

interface ClerkUserLike {
  id: string;
  unsafeMetadata?: Record<string, unknown>;
  updateMetadata?: (params: { unsafeMetadata: Record<string, unknown> }) => Promise<unknown>;
  update?: (params: { unsafeMetadata: Record<string, unknown> }) => Promise<unknown>;
}
interface ClerkLike { loaded?: boolean; user?: ClerkUserLike | null }

/** The account id a persistence scope belongs to, or null for guest and local scopes. */
export const guideAccountIdOf = (scope: string): string | null =>
  scope.startsWith('account:') ? decodeURIComponent(scope.slice('account:'.length)) : null;

const readClerkUser = (accountId: string): ClerkUserLike | null | undefined => {
  const clerk = (window as unknown as { Clerk?: ClerkLike }).Clerk;
  if (!clerk?.loaded) return undefined;
  return clerk.user?.id === accountId ? clerk.user : null;
};

/** Waits briefly for Clerk to finish loading. Null when the signed-in user is not this account or never loads. */
const waitForUser = async (accountId: string): Promise<ClerkUserLike | null> => {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const user = readClerkUser(accountId);
    if (user !== undefined) return user;
    if (Date.now() > deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

/** The account copy: the stored value, null when there is none yet, or 'unavailable' when it cannot be read now. */
export const readAccountGuide = async (scope: string): Promise<unknown | null | 'unavailable'> => {
  const accountId = guideAccountIdOf(scope);
  if (!accountId || typeof window === 'undefined') return 'unavailable';
  const user = await waitForUser(accountId);
  if (!user) return 'unavailable';
  const raw = user.unsafeMetadata?.[METADATA_KEY];
  if (typeof raw !== 'string') return null;
  try { return JSON.parse(raw) as unknown; } catch { return null; }
};

let writes: Promise<unknown> = Promise.resolve();
/** Saves the account copy. Writes go out in order; a failed write leaves the device copy as the record. */
export const writeAccountGuide = (scope: string, value: unknown): Promise<void> => {
  const accountId = guideAccountIdOf(scope);
  if (!accountId || typeof window === 'undefined') return Promise.resolve();
  const next = writes.then(async () => {
    const user = readClerkUser(accountId);
    if (!user) return;
    const unsafeMetadata = { [METADATA_KEY]: JSON.stringify(value) };
    if (user.updateMetadata) await user.updateMetadata({ unsafeMetadata });
    else await user.update?.({ unsafeMetadata: { ...user.unsafeMetadata, ...unsafeMetadata } });
  }).catch(() => undefined);
  writes = next;
  return next;
};
