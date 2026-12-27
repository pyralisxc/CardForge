import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { buildGoogleDriveProjectAuthorizationUrl, getGoogleDriveConnectionLoginHint } from '@/features/project/server';
import { getSafeLocalReturnPath } from '@/infrastructure/auth/clerk';
import { getGoogleDriveProjectAccount, readGoogleDriveAccountId, toGoogleDriveProjectErrorResponse } from '../_helpers';

export const dynamic = 'force-dynamic';

/** A Google account email or a numeric Google profile id from Drive's "Open with". */
const readLoginHint = (value: string | null): string | null => {
  const hint = value?.trim() ?? '';
  if (!hint || hint.length > 254) return null;
  if (/^\d{1,64}$/u.test(hint)) return hint;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(hint) ? hint : null;
};

export async function GET(request: Request) {
  try {
    const { ownerUserId } = await getGoogleDriveProjectAccount();
    const params = new URL(request.url).searchParams;
    const state = randomBytes(32).toString('base64url');
    const ownerFingerprint = createHash('sha256').update(ownerUserId).digest('base64url');
    const returnTo = getSafeLocalReturnPath(
      params.get('returnTo') ?? undefined,
      '/account?section=profile&utility=storage',
    );
    const forceConsent = params.get('consent') === '1';
    // "Add another Google account" asks Google to show its account chooser with no hint.
    const chooseAccount = params.get('add') === '1';
    const accountId = readGoogleDriveAccountId(params.get('account'));
    // Relinking a removed account: its saved email is gone, but its Google profile id still names it.
    const loginHint = readLoginHint(params.get('hint'))
      ?? (chooseAccount ? null : await getGoogleDriveConnectionLoginHint(ownerUserId, accountId) ?? (accountId ? readLoginHint(accountId) : null));
    const cookieStore = await cookies();
    cookieStore.set('cardforge_google_drive_oauth_state', state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/project-sources/google-drive',
      maxAge: 10 * 60,
    });
    cookieStore.set('cardforge_google_drive_owner', ownerFingerprint, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/project-sources/google-drive',
      maxAge: 10 * 60,
    });
    cookieStore.set('cardforge_google_drive_return_to', returnTo, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/project-sources/google-drive',
      maxAge: 10 * 60,
    });
    // Kept so the one consent retry asks for the same Google account.
    cookieStore.set('cardforge_google_drive_login_hint', loginHint ?? '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/project-sources/google-drive',
      maxAge: loginHint ? 10 * 60 : 0,
    });
    // Keeps the account chooser on the one consent retry when adding another account.
    cookieStore.set('cardforge_google_drive_add', chooseAccount ? '1' : '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/project-sources/google-drive',
      maxAge: chooseAccount ? 10 * 60 : 0,
    });
    // Marks the one consent retry so a grant that still lacks offline access cannot loop.
    cookieStore.set('cardforge_google_drive_consent_retry', forceConsent ? '1' : '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/project-sources/google-drive',
      maxAge: forceConsent ? 10 * 60 : 0,
    });
    return NextResponse.redirect(buildGoogleDriveProjectAuthorizationUrl(state, { loginHint, forceConsent, chooseAccount: chooseAccount && !loginHint }));
  } catch (error) {
    return toGoogleDriveProjectErrorResponse(error, 'Unable to start Google Drive authorization.');
  }
}
