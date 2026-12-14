import { NextResponse } from 'next/server';

import { getCurrentCardforgeEntitlement } from '@/features/account/server';
import {
  getGoogleDriveProjectConnection,
  getGoogleDriveProjectSummary,
  ProjectStorageProviderError,
  readDriveOpenState,
} from '@/features/project/server';
import { createAuthRouteHref } from '@/infrastructure/auth/clerk';
import { getPublicAppUrl } from '@/infrastructure/http/publicUrl';

export const dynamic = 'force-dynamic';

const OPEN_PATH = '/api/project-sources/google-drive/open';

const redirectTo = (path: string) => NextResponse.redirect(new URL(path, getPublicAppUrl()));

const deskNotice = (status: 'error' | 'cancelled', message?: string) => {
  const params = new URLSearchParams({ section: 'desk', storage: `google-drive-${status}` });
  if (message) params.set('message', message.slice(0, 240));
  return redirectTo(`/account?${params.toString()}`);
};

/**
 * Drive's "Open with CardForge". Treated as a sign-in: a signed-out person
 * signs in first; a CardForge account with no Drive link, or a link that needs
 * signing in again, connects the account Drive opened the file from, once.
 * A link to a different Google account is left alone. Then the Desk opens the Set.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const rawState = params.get('state');
  const state = readDriveOpenState(rawState);
  if (!state || !rawState) return deskNotice('error', 'Google Drive sent a file CardForge could not read. Open it again from Drive.');
  const selfPath = `${OPEN_PATH}?${new URLSearchParams({ state: rawState, attempt: '1' }).toString()}`;

  const storage = params.get('storage');
  if (storage === 'google-drive-cancelled') return deskNotice('cancelled');
  if (storage === 'google-drive-error') return deskNotice('error', params.get('message') ?? undefined);

  const entitlement = await getCurrentCardforgeEntitlement().catch(() => null);
  if (!entitlement?.isSignedIn || !entitlement.accountUserId) {
    return redirectTo(createAuthRouteHref('/sign-in', selfPath));
  }
  try {
    const connection = await getGoogleDriveProjectConnection(entitlement.accountUserId);
    const reconnect = () => {
      const connect = new URLSearchParams({ returnTo: selfPath });
      if (state.googleUserId) connect.set('hint', state.googleUserId);
      return redirectTo(`/api/project-sources/google-drive/connect?${connect.toString()}`);
    };
    const firstPass = params.get('attempt') !== '1' || storage !== 'google-drive-connected';
    if (!connection.connected) {
      if (!firstPass) return deskNotice('error', 'Google Drive didn’t finish linking, so the file didn’t open. Open it again from Drive.');
      return reconnect();
    }
    if (state.googleUserId && connection.accountId !== state.googleUserId) {
      // Never replace a link from here: the linked account's Sets depend on it.
      return deskNotice('error', `This file is in a different Google account from ${connection.displayName ?? 'the one linked to CardForge'}. Nothing changed. Open the file from the linked account's Drive.`);
    }
    try {
      await getGoogleDriveProjectSummary({ ownerUserId: entitlement.accountUserId, fileId: state.fileId });
    } catch (error) {
      if (firstPass && error instanceof ProjectStorageProviderError && error.kind === 'authentication') return reconnect();
      throw error;
    }
    return redirectTo(`/account?${new URLSearchParams({ section: 'desk', openDrive: state.fileId }).toString()}`);
  } catch (error) {
    const message = error instanceof ProjectStorageProviderError
      ? error.message
      : 'CardForge could not open that Drive file.';
    return deskNotice('error', message);
  }
}
