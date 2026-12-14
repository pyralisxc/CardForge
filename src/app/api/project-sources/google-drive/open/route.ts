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
 * signs in first, and a CardForge account linked to a different Google
 * account (or none) connects the one Drive opened the file from, once. Then
 * the Desk opens the Set.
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
    const sameAccount = connection.connected && (!state.googleUserId || connection.accountId === state.googleUserId);
    if (!sameAccount) {
      if (params.get('attempt') === '1' && storage === 'google-drive-connected') {
        return deskNotice('error', 'This file is in a different Google account from the one linked to CardForge. Link that account in Locations, then open the file again.');
      }
      const connect = new URLSearchParams({ returnTo: selfPath });
      if (state.googleUserId) connect.set('hint', state.googleUserId);
      return redirectTo(`/api/project-sources/google-drive/connect?${connect.toString()}`);
    }
    await getGoogleDriveProjectSummary({ ownerUserId: entitlement.accountUserId, fileId: state.fileId });
    return redirectTo(`/account?${new URLSearchParams({ section: 'desk', openDrive: state.fileId }).toString()}`);
  } catch (error) {
    const message = error instanceof ProjectStorageProviderError
      ? error.message
      : 'CardForge could not open that Drive file.';
    return deskNotice('error', message);
  }
}
