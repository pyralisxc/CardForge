/**
 * A new account's Welcome answers (what they are excited to make, and how their Desk starts) live on
 * the account itself (Clerk user metadata), like Guide progress, so the question is asked once per
 * person on any device. No CardForge table or route. A device copy keeps the question from coming back
 * when the account copy cannot be written right now.
 */
const METADATA_KEY = 'cardforgeWelcome';
const DEVICE_KEY_PREFIX = 'cardforge:welcome:';
const WAIT_MS = 6000;

export const DESK_WELCOME_INTERESTS = [
  { id: 'playing-cards', label: 'Playing cards' },
  { id: 'trading-cards', label: 'Trading card game' },
  { id: 'tabletop', label: 'Board or tabletop game' },
  { id: 'study', label: 'Flash or study cards' },
  { id: 'events', label: 'Event or party cards' },
  { id: 'other', label: 'Something else' },
] as const;
export type DeskWelcomeInterestId = typeof DESK_WELCOME_INTERESTS[number]['id'];
export type DeskWelcomeStart = 'blank' | 'standard-deck';

export interface DeskWelcomeAnswers {
  version: 1;
  interests: DeskWelcomeInterestId[];
  /** Their own words, trimmed and capped. */
  note: string;
  start: DeskWelcomeStart | 'skipped';
  answeredAt: string;
}

export const DESK_WELCOME_NOTE_MAX = 280;

interface ClerkUserLike {
  id: string;
  unsafeMetadata?: Record<string, unknown>;
  updateMetadata?: (params: { unsafeMetadata: Record<string, unknown> }) => Promise<unknown>;
  update?: (params: { unsafeMetadata: Record<string, unknown> }) => Promise<unknown>;
}
interface ClerkLike { loaded?: boolean; user?: ClerkUserLike | null }

export const deskWelcomeAccountIdOf = (scope: string): string | null =>
  scope.startsWith('account:') ? decodeURIComponent(scope.slice('account:'.length)) : null;

const readClerkUser = (accountId: string): ClerkUserLike | null | undefined => {
  const clerk = (window as unknown as { Clerk?: ClerkLike }).Clerk;
  if (!clerk?.loaded) return undefined;
  return clerk.user?.id === accountId ? clerk.user : null;
};

const waitForUser = async (accountId: string): Promise<ClerkUserLike | null> => {
  const deadline = Date.now() + WAIT_MS;
  for (;;) {
    const user = readClerkUser(accountId);
    if (user !== undefined) return user;
    if (Date.now() > deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

const isInterestId = (value: unknown): value is DeskWelcomeInterestId =>
  DESK_WELCOME_INTERESTS.some((interest) => interest.id === value);

export const parseDeskWelcomeAnswers = (raw: unknown): DeskWelcomeAnswers | null => {
  if (typeof raw !== 'string') return null;
  try {
    const value = JSON.parse(raw) as Partial<DeskWelcomeAnswers>;
    if (value?.version !== 1) return null;
    if (value.start !== 'blank' && value.start !== 'standard-deck' && value.start !== 'skipped') return null;
    return {
      version: 1,
      interests: Array.isArray(value.interests) ? value.interests.filter(isInterestId) : [],
      note: typeof value.note === 'string' ? value.note.slice(0, DESK_WELCOME_NOTE_MAX) : '',
      start: value.start,
      answeredAt: typeof value.answeredAt === 'string' ? value.answeredAt : '',
    };
  } catch {
    return null;
  }
};

const readDeviceCopy = (accountId: string): DeskWelcomeAnswers | null => {
  try { return parseDeskWelcomeAnswers(window.localStorage.getItem(`${DEVICE_KEY_PREFIX}${accountId}`)); } catch { return null; }
};

/** The stored answers, null when this account has not answered yet, or 'unavailable' when it cannot be read now. */
export const readDeskWelcome = async (scope: string): Promise<DeskWelcomeAnswers | null | 'unavailable'> => {
  const accountId = deskWelcomeAccountIdOf(scope);
  if (!accountId || typeof window === 'undefined') return 'unavailable';
  const device = readDeviceCopy(accountId);
  if (device) return device;
  const user = await waitForUser(accountId);
  if (!user) return 'unavailable';
  return parseDeskWelcomeAnswers(user.unsafeMetadata?.[METADATA_KEY]);
};

/** Saves the answers on this device at once and on the account when it can. */
export const writeDeskWelcome = async (scope: string, answers: DeskWelcomeAnswers): Promise<void> => {
  const accountId = deskWelcomeAccountIdOf(scope);
  if (!accountId || typeof window === 'undefined') return;
  const serialized = JSON.stringify(answers);
  try { window.localStorage.setItem(`${DEVICE_KEY_PREFIX}${accountId}`, serialized); } catch { /* device copy is best effort */ }
  const user = readClerkUser(accountId);
  if (!user) return;
  const unsafeMetadata = { [METADATA_KEY]: serialized };
  try {
    if (user.updateMetadata) await user.updateMetadata({ unsafeMetadata });
    else await user.update?.({ unsafeMetadata: { ...user.unsafeMetadata, ...unsafeMetadata } });
  } catch {
    // The device copy keeps the question from repeating here; another device may ask once more.
  }
};
