import { NextResponse } from 'next/server';

import { getCurrentCardforgeEntitlement } from '@/features/account/server';
import {
  getGoogleDriveProjectConnection,
  getGoogleDriveProjectSummary,
  listGoogleDriveProjectConnections,
  ProjectStorageProviderError,
  readDriveOpenState,
  DRIVE_OPEN_PATH,
} from '@/features/project/server';
import { createAuthRouteHref } from '@/infrastructure/auth/clerk';
import { getPublicAppUrl } from '@/infrastructure/http/publicUrl';

export const dynamic = 'force-dynamic';

const OPEN_PATH = DRIVE_OPEN_PATH;

const redirectTo = (path: string) => NextResponse.redirect(new URL(path, getPublicAppUrl()));

const deskNotice = (status: 'error' | 'cancelled', message?: string) => {
  const params = new URLSearchParams({ section: 'desk', storage: `google-drive-${status}` });
  if (message) params.set('message', message.slice(0, 240));
  return redirectTo(`/account?${params.toString()}`);
};

/**
 * Drive's "Open with CardForge". Treated as a sign-in: a signed-out person
 * signs in first; when the Google account Drive opened the file from is not
 * linked yet (or its link needs signing in again), the Desk shows CardForge's
 * link step, and its Continue (`link=1`) starts Google's screen for that
 * account, once, alongside any accounts already linked. Then the Desk opens
 * the Set through that account.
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
    const ownerUserId = entitlement.accountUserId;
    const linked = state.googleUserId
      ? (await listGoogleDriveProjectConnections(ownerUserId)).find((item) => item.accountId === state.googleUserId) ?? null
      : await getGoogleDriveProjectConnection(ownerUserId);
    const connection = linked ?? { connected: false as const };
    const accountId = state.googleUserId ?? null;
    const reconnect = () => {
      const connect = new URLSearchParams({ returnTo: selfPath });
      if (state.googleUserId) connect.set('hint', state.googleUserId);
      return redirectTo(`/api/project-sources/google-drive/connect?${connect.toString()}`);
    };
    const firstPass = params.get('attempt') !== '1' || storage !== 'google-drive-connected';
    // Before Google's screen, the Desk shows CardForge's link step (why, and what CardForge can touch).
    // Its "Continue with Google" comes back here with link=1, which starts Google's screen only when
    // the link is still needed, so a stale Desk tab or a reused link just opens the file.
    const askOnDesk = (reason: 'link' | 'reconnect') => (params.get('link') === '1'
      ? reconnect()
      : redirectTo(`/account?${new URLSearchParams({ section: 'desk', driveLink: rawState, driveLinkReason: reason }).toString()}`));
    if (!connection.connected) {
      if (!firstPass) {
        return deskNotice('error', state.googleUserId
          ? 'The file is in a different Google account from the one you linked (that account is now linked too). Open it again from Drive and choose the account the file is in.'
          : 'Google Drive didn’t finish linking, so the file didn’t open. Open it again from Drive.');
      }
      return askOnDesk('link');
    }
    try {
      await getGoogleDriveProjectSummary({ ownerUserId, fileId: state.fileId, accountId });
    } catch (error) {
      if (firstPass && error instanceof ProjectStorageProviderError && error.kind === 'authentication') return askOnDesk('reconnect');
      throw error;
    }
    const open = new URLSearchParams({ section: 'desk', openDrive: state.fileId });
    if (accountId) open.set('driveAccount', accountId);
    return redirectTo(`/account?${open.toString()}`);
  } catch (error) {
    const message = error instanceof ProjectStorageProviderError
      ? error.message
      : 'CardForge could not open that Drive file.';
    return deskNotice('error', message);
  }
}
