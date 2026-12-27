"use client";

import { ApiClientError } from '@/infrastructure/http/clientResponses';
import type { ProjectDocumentV1 } from '../model/projectDocument';
import type { GoogleDriveProjectConnectionSummary } from '../model/googleDriveProject';
import { DEFAULT_WORK_LOCATION_PREFERENCE, readDefaultWorkLocationPreference, toDefaultWorkLocationPreference } from '../model/workLocations';
import { readProjectPreference, writeProjectPreference } from '../persistence/preferences';
import { loadGoogleDriveConnections } from './googleDriveConnect';
import { saveCardSetToGoogleDrive } from './googleDriveProjectTransfer';
import { saveNewSetToDefaultHome } from './localProjectFolder';

export type SaveNewSetToDefaultLocationResult =
  | { saved: true; where: string }
  | { saved: false; reason: 'no-default' | 'unsupported' | 'permission' | 'failed' | 'drive-unavailable' | 'drive-account-removed'; message?: string };

const isDriveReady = (connection: GoogleDriveProjectConnectionSummary | null | undefined) => Boolean(
  connection?.connected && connection.status === 'active' && connection.rootFolderId,
);

const DEVICE_FALLBACK = 'New Sets now stay on this device. You can pick another default in Save & move.';

/**
 * When the Google account a Drive default names is no longer linked, the
 * default becomes this device, and the person is told which account it was.
 * Returns the notice to show, or null when the default still stands.
 */
export const fallBackFromRemovedDriveDefault = async (
  linkedAccountIds: readonly string[],
  { removedPrimary = false }: { removedPrimary?: boolean } = {},
): Promise<string | null> => {
  const stored = readDefaultWorkLocationPreference(await readProjectPreference<unknown>(DEFAULT_WORK_LOCATION_PREFERENCE).catch(() => null));
  if (stored?.id !== 'google-drive') return null;
  // A Drive default that names no account means the first-linked account, so removing that account removes it.
  if (stored.driveAccountId ? linkedAccountIds.includes(stored.driveAccountId) : linkedAccountIds.length > 0 && !removedPrimary) return null;
  await writeProjectPreference(DEFAULT_WORK_LOCATION_PREFERENCE, 'device').catch(() => undefined);
  return `Your default location was Google Drive${stored.driveAccountEmail ? ` (${stored.driveAccountEmail})` : ''}, which is no longer linked. ${DEVICE_FALLBACK}`;
};

/**
 * A Drive default that names no Google account means the first-linked one.
 * Once the links are known, write that account into it, so the default keeps
 * pointing at the same account when another is linked or one is removed.
 */
export const pinDriveDefaultToAccount = async (
  connections: readonly GoogleDriveProjectConnectionSummary[],
): Promise<void> => {
  const raw = await readProjectPreference<unknown>(DEFAULT_WORK_LOCATION_PREFERENCE).catch(() => null);
  const stored = readDefaultWorkLocationPreference(raw);
  const primary = connections.find((item) => item.connected && item.accountId);
  if (stored?.id !== 'google-drive' || stored.driveAccountId || !primary?.accountId) return;
  await writeProjectPreference(
    DEFAULT_WORK_LOCATION_PREFERENCE,
    toDefaultWorkLocationPreference('google-drive', { accountId: primary.accountId, email: primary.displayName }),
  ).catch(() => undefined);
};

/**
 * Applies the chosen default to a Set that was just created. Google Drive is
 * used only when the person chose it as this browser's default and that
 * account's link is usable; a local default folder keeps its existing
 * behavior; otherwise the Set stays in this browser, as it always did.
 */
export const saveNewSetToDefaultLocation = async ({
  setId,
  name,
  driveConnection,
  renderThumbnail,
}: {
  setId: string;
  name: string;
  driveConnection: GoogleDriveProjectConnectionSummary | null | undefined;
  renderThumbnail?: (document: ProjectDocumentV1) => Promise<string | null>;
}): Promise<SaveNewSetToDefaultLocationResult> => {
  const preference = readDefaultWorkLocationPreference(await readProjectPreference<unknown>(DEFAULT_WORK_LOCATION_PREFERENCE).catch(() => null));
  if (preference?.id === 'google-drive') {
    // The link the page already holds is enough when it is the default's account; otherwise read the links rather than guess.
    const known = driveConnection?.connected && driveConnection.accountId
      && (!preference.driveAccountId || driveConnection.accountId === preference.driveAccountId)
      ? driveConnection
      : null;
    const connections = known ? null : await loadGoogleDriveConnections().catch(() => null);
    if (connections) {
      const removed = await fallBackFromRemovedDriveDefault(connections.flatMap((item) => item.connected && item.accountId ? [item.accountId] : []));
      if (removed) return { saved: false, reason: 'drive-account-removed', message: removed };
    }
    const connection = known ?? (preference.driveAccountId
      ? connections?.find((item) => item.accountId === preference.driveAccountId) ?? null
      : connections?.[0] ?? driveConnection ?? null);
    if (!isDriveReady(connection)) {
      return { saved: false, reason: 'drive-unavailable', message: 'Google Drive needs attention in Profile → Connected accounts before new Sets can save there.' };
    }
    try {
      await saveCardSetToGoogleDrive({ setId, name, asNew: true, renderThumbnail, accountId: connection?.accountId ?? null });
      return { saved: true, where: connections && connections.length > 1 && connection?.displayName ? `Google Drive (${connection.displayName})` : 'Google Drive' };
    } catch (error) {
      // The account may have been removed elsewhere since the page read its links.
      if (error instanceof ApiClientError && error.code === 'google_drive_account_not_linked') {
        const remaining = await loadGoogleDriveConnections().catch(() => null);
        const removed = remaining
          ? await fallBackFromRemovedDriveDefault(remaining.flatMap((item) => item.connected && item.accountId ? [item.accountId] : []), { removedPrimary: !preference.driveAccountId })
          : null;
        if (removed) return { saved: false, reason: 'drive-account-removed', message: removed };
      }
      return { saved: false, reason: 'failed', message: error instanceof Error ? error.message : 'The Set was not written to Google Drive.' };
    }
  }
  const result = await saveNewSetToDefaultHome(setId);
  return result.saved ? { saved: true, where: result.binding.folderName } : result;
};
