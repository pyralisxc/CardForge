import { createHash, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { connectGoogleDriveProjectStorage, ProjectStorageProviderError } from '@/features/project/server';
import { getSafeLocalReturnPath } from '@/infrastructure/auth/clerk';
import { getPublicAppUrl } from '@/infrastructure/http/publicUrl';
import { getGoogleDriveProjectAccount } from '../_helpers';

export const dynamic = 'force-dynamic';

const safeStateMatch = (expected: string, received: string): boolean => {
  const left = Buffer.from(expected);
  const right = Buffer.from(received);
  return left.length === right.length && timingSafeEqual(left, right);
};

const UNCHANGED = 'Your work and any existing Drive link are unchanged.';

const clearCookie = (response: NextResponse, name: string) => {
  response.cookies.set(name, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/project-sources/google-drive',
    maxAge: 0,
  });
};

/**
 * Plain copy for Google's own OAuth errors. Google's codes (for example
 * `access_denied`) never reach the page; a cancel is not an error.
 */
const describeProviderError = (error: string): { status: 'cancelled' | 'error'; message?: string } => (
  error === 'access_denied'
    ? { status: 'cancelled' }
    : { status: 'error', message: `Google couldn't finish connecting Drive. ${UNCHANGED}` }
);

const accountRedirect = (status: 'connected' | 'cancelled' | 'error', returnTo: string | undefined, message?: string, linkedAccountId?: string | null) => {
  const url = new URL(getSafeLocalReturnPath(returnTo, '/account?section=profile&utility=storage'), getPublicAppUrl());
  url.searchParams.set('storage', `google-drive-${status}`);
  // Names the Google account just linked, so the follow-up asks about that one when several are linked.
  if (linkedAccountId) url.searchParams.set('driveAccount', linkedAccountId);
  if (message) url.searchParams.set('message', message.slice(0, 240));
  const response = NextResponse.redirect(url);
  clearCookie(response, 'cardforge_google_drive_consent_retry');
  clearCookie(response, 'cardforge_google_drive_login_hint');
  clearCookie(response, 'cardforge_google_drive_add');
  response.cookies.set('cardforge_google_drive_oauth_state', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/project-sources/google-drive',
    maxAge: 0,
  });
  response.cookies.set('cardforge_google_drive_return_to', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/project-sources/google-drive',
    maxAge: 0,
  });
  response.cookies.set('cardforge_google_drive_owner', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/project-sources/google-drive',
    maxAge: 0,
  });
  return response;
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code') ?? '';
  const state = url.searchParams.get('state') ?? '';
  const providerError = url.searchParams.get('error');
  const providerErrorDescription = url.searchParams.get('error_description');
  const cookieStore = await cookies();
  const expectedState = cookieStore.get('cardforge_google_drive_oauth_state')?.value ?? '';
  const expectedOwner = cookieStore.get('cardforge_google_drive_owner')?.value ?? '';
  const returnTo = cookieStore.get('cardforge_google_drive_return_to')?.value;
  const consentRetried = cookieStore.get('cardforge_google_drive_consent_retry')?.value === '1';
  const loginHint = cookieStore.get('cardforge_google_drive_login_hint')?.value ?? '';
  const addingAccount = cookieStore.get('cardforge_google_drive_add')?.value === '1';
  if (providerError) {
    if (providerError !== 'access_denied') console.warn('Google Drive authorization returned an error:', providerError, providerErrorDescription);
    const described = describeProviderError(providerError);
    return accountRedirect(described.status, returnTo, described.message);
  }
  if (!code || !state || !expectedState || !safeStateMatch(expectedState, state)) {
    return accountRedirect('error', returnTo, 'The Google Drive connection expired or failed its security check.');
  }
  try {
    const { ownerUserId } = await getGoogleDriveProjectAccount();
    const currentOwner = createHash('sha256').update(ownerUserId).digest('base64url');
    if (!expectedOwner || !safeStateMatch(expectedOwner, currentOwner)) {
      return accountRedirect('error', undefined, 'The CardForge account changed while Google Drive was connecting. Start the connection again from the account that should own it.');
    }
    const linked = await connectGoogleDriveProjectStorage({ ownerUserId, code });
    return accountRedirect('connected', returnTo, undefined, linked.accountId);
  } catch (error) {
    if (error instanceof ProjectStorageProviderError && error.code === 'google_drive_offline_access_missing' && !consentRetried) {
      // Google returns a refresh token only from a consent screen. Ask once more with consent shown.
      const retry = new URL('/api/project-sources/google-drive/connect', getPublicAppUrl());
      retry.searchParams.set('consent', '1');
      if (loginHint) retry.searchParams.set('hint', loginHint);
      else if (addingAccount) retry.searchParams.set('add', '1');
      retry.searchParams.set('returnTo', getSafeLocalReturnPath(returnTo, '/account?section=profile&utility=storage'));
      return NextResponse.redirect(retry);
    }
    if (error instanceof ProjectStorageProviderError && error.code === 'google_drive_scope_missing') {
      return accountRedirect('error', returnTo, `Google Drive wasn't connected because Drive access was left unticked on Google's screen. ${UNCHANGED}`);
    }
    console.error('Google Drive project callback failed:', error);
    return accountRedirect('error', returnTo, error instanceof Error ? error.message : 'Unable to connect Google Drive.');
  }
}
