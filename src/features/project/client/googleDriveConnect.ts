"use client";

import { readApiError } from '@/infrastructure/http/clientResponses';

import type { GoogleDriveProjectConnectionSummary } from '../model/googleDriveProject';

/**
 * The one CardForge line shown before Google's screen. Keep it true to what the
 * server enforces: CardForge opens only Sets, art and fonts, and writes to Drive
 * only for a save, a delete (Trash) or a folder the person asks it to make.
 */
export const GOOGLE_DRIVE_TRUST_LINE = 'CardForge only opens your card files, art and fonts, and only changes something in Drive when you save, delete or make a folder here.';

export const GOOGLE_DRIVE_STATUS_PARAM = 'storage';
export type GoogleDriveConnectResult = 'connected' | 'cancelled' | 'error';

interface ExternalAccountLike {
  provider?: string | null;
  emailAddress?: string | null;
}

/** The Google account someone signed in with, so the offer can name it. Email sign-ups have none. */
export const getGoogleSignInEmail = (user: { externalAccounts?: readonly ExternalAccountLike[] | null } | null | undefined): string | null => {
  const google = user?.externalAccounts?.find((account) => account.provider === 'google' || account.provider === 'oauth_google');
  const email = google?.emailAddress?.trim() ?? '';
  return email.includes('@') ? email : null;
};

/**
 * The signed-in person's Google email from Clerk's browser session, read from
 * the `window.Clerk` global so project code stays free of Clerk's Next.js
 * bindings (it is also bundled outside Next). Null until Clerk has loaded.
 */
export const readSignedInGoogleEmail = (): string | null => {
  if (typeof window === 'undefined') return null;
  const clerk = (window as { Clerk?: { user?: { externalAccounts?: readonly ExternalAccountLike[] | null } | null } }).Clerk;
  return getGoogleSignInEmail(clerk?.user);
};

type ClerkBrowserSignOut = (options?: { redirectUrl?: string }) => Promise<unknown>;

const readClerkBrowser = (): { signOut?: ClerkBrowserSignOut } | null => (
  typeof window === 'undefined' ? null : (window as { Clerk?: { signOut?: ClerkBrowserSignOut } }).Clerk ?? null
);

/**
 * Signs out of CardForge, then signs in again and returns to `returnTo` (for
 * "use another CardForge account"). False when sign-in hasn't loaded yet, so
 * nothing happened and the caller can say so.
 */
export const switchCardforgeAccount = (returnTo: string): boolean => {
  const clerk = readClerkBrowser();
  if (!clerk?.signOut) return false;
  void clerk.signOut({ redirectUrl: `/sign-in?${new URLSearchParams({ redirect_url: returnTo }).toString()}` });
  return true;
};

/** The current page without a previous Drive result, so returning from Google lands where the person was. */
export const getCurrentReturnPath = (): string => {
  if (typeof window === 'undefined') return '/account';
  const url = new URL(window.location.href);
  url.searchParams.delete(GOOGLE_DRIVE_STATUS_PARAM);
  url.searchParams.delete('message');
  // A Drive result alone sends /account to Library > Locations, so a person who
  // connected from the Desk is returned to the Desk explicitly.
  if (url.pathname === '/account' && !url.searchParams.has('section')) url.searchParams.set('section', 'desk');
  return `${url.pathname}${url.search}${url.hash}`;
};

/**
 * Starts Google's screen. `hint` preselects an account; `add` shows Google's
 * account chooser to link another Google account beside those already linked.
 */
export const createGoogleDriveConnectHref = ({
  returnTo = getCurrentReturnPath(),
  hint = null,
  add = false,
  account = null,
}: {
  returnTo?: string;
  hint?: string | null;
  add?: boolean;
  /** Reconnect a linked Google account; the server supplies its sign-in hint. */
  account?: string | null;
} = {}): string => {
  const params = new URLSearchParams({ returnTo });
  if (hint) params.set('hint', hint);
  else if (account) params.set('account', account);
  else if (add) params.set('add', '1');
  return `/api/project-sources/google-drive/connect?${params.toString()}`;
};

/** Adds `account=` to a Drive API path when a request is for one linked Google account. */
export const withGoogleDriveAccount = (path: string, accountId: string | null | undefined): string => {
  if (!accountId) return path;
  return `${path}${path.includes('?') ? '&' : '?'}account=${encodeURIComponent(accountId)}`;
};

export const createSignInHref = (returnTo = getCurrentReturnPath()): string => (
  `/sign-in?${new URLSearchParams({ redirect_url: returnTo }).toString()}`
);

export const readGoogleDriveConnectResult = (params: URLSearchParams): GoogleDriveConnectResult | null => {
  const value = params.get(GOOGLE_DRIVE_STATUS_PARAM);
  return value === 'google-drive-connected' ? 'connected'
    : value === 'google-drive-cancelled' ? 'cancelled'
      : value === 'google-drive-error' ? 'error'
        : null;
};

export const loadGoogleDriveConnection = async (accountId: string | null = null): Promise<GoogleDriveProjectConnectionSummary> => {
  const response = await fetch(withGoogleDriveAccount('/api/project-sources/google-drive?connection=1', accountId), { cache: 'no-store' });
  if (!response.ok) throw await readApiError(response, 'CardForge could not read the Google Drive link.');
  return await response.json() as GoogleDriveProjectConnectionSummary;
};

/** Every linked Google account, the first-linked (primary) one first. */
export const loadGoogleDriveConnections = async (): Promise<GoogleDriveProjectConnectionSummary[]> => {
  const response = await fetch('/api/project-sources/google-drive?connections=1', { cache: 'no-store' });
  if (!response.ok) throw await readApiError(response, 'CardForge could not read the linked Google accounts.');
  const value = await response.json() as { connections?: GoogleDriveProjectConnectionSummary[] };
  return Array.isArray(value.connections) ? value.connections : [];
};
