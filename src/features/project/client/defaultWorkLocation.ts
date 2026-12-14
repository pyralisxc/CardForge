"use client";

import type { ProjectDocumentV1 } from '../model/projectDocument';
import type { GoogleDriveProjectConnectionSummary } from '../model/googleDriveProject';
import { DEFAULT_WORK_LOCATION_PREFERENCE } from '../model/workLocations';
import { readProjectPreference } from '../persistence/preferences';
import { loadGoogleDriveConnection } from './googleDriveConnect';
import { saveCardSetToGoogleDrive } from './googleDriveProjectTransfer';
import { saveNewSetToDefaultHome } from './localProjectFolder';

export type SaveNewSetToDefaultLocationResult =
  | { saved: true; where: string }
  | { saved: false; reason: 'no-default' | 'unsupported' | 'permission' | 'failed' | 'drive-unavailable'; message?: string };

const isDriveReady = (connection: GoogleDriveProjectConnectionSummary | null | undefined) => Boolean(
  connection?.connected && connection.status === 'active' && connection.rootFolderId,
);

/**
 * Applies the chosen default to a Set that was just created. Google Drive is
 * used only when the person chose it as this browser's default and the link is
 * usable; a local default folder keeps its existing behavior; otherwise the Set
 * stays in this browser, as it always did.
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
  const preference = await readProjectPreference<unknown>(DEFAULT_WORK_LOCATION_PREFERENCE).catch(() => null);
  if (preference === 'google-drive') {
    // The page may still be loading the link; read it rather than guess.
    const connection = driveConnection ?? await loadGoogleDriveConnection().catch(() => null);
    if (!isDriveReady(connection)) {
      return { saved: false, reason: 'drive-unavailable', message: 'Google Drive needs attention in Locations before new Sets can save there.' };
    }
    try {
      await saveCardSetToGoogleDrive({ setId, name, asNew: true, renderThumbnail });
      return { saved: true, where: 'Google Drive' };
    } catch (error) {
      return { saved: false, reason: 'failed', message: error instanceof Error ? error.message : 'The Set was not written to Google Drive.' };
    }
  }
  const result = await saveNewSetToDefaultHome(setId);
  return result.saved ? { saved: true, where: result.binding.folderName } : result;
};
