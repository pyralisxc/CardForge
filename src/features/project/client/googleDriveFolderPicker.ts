"use client";

import { readApiError } from '@/infrastructure/http/clientResponses';
import { observeProviderBoundaryResponse } from '@/features/analytics/client/tracking';
import {
  GOOGLE_DRIVE_FOLDER_MIME_TYPE,
  GOOGLE_DRIVE_PROJECT_ALIAS_MIME_TYPES,
  GOOGLE_DRIVE_PROJECT_MIME_TYPE,
  isGoogleDriveFileId,
  type GoogleDriveFolderSelection,
} from '../model/googleDriveProject';
import { PROJECT_LIBRARY_CHANGE_EVENT } from './assets';
import { disconnectGoogleDriveProjectBinding } from './googleDriveProjectTransfer';
import { loadGoogleDriveConnection } from './googleDriveConnect';

type DriveAccount = string | null | undefined;
import { pickGoogleDriveItems } from './googleDrivePicker';

const notifyProjectLibraryChanged = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(PROJECT_LIBRARY_CHANGE_EVENT));
};

const finishDestinationChange = async (accountId: DriveAccount) => {
  await disconnectGoogleDriveProjectBinding(accountId);
  notifyProjectLibraryChanged();
};

const persistSelectedFolder = async (
  selected: GoogleDriveFolderSelection,
  accountId: DriveAccount,
): Promise<GoogleDriveFolderSelection> => {
  const response = await observeProviderBoundaryResponse('google_drive', 'folder_select', () => fetch('/api/project-sources/google-drive', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderId: selected.id, resourceKey: selected.resourceKey ?? null, ...(accountId ? { accountId } : {}) }),
  }));
  if (!response.ok) throw await readApiError(response, 'Unable to use that Google Drive folder for CardForge projects.');
  return await response.json() as GoogleDriveFolderSelection;
};

/**
 * `drive.file` intentionally does not turn folder ACL access into blanket app access
 * for every pre-existing child. Open a Picker rooted at the chosen project folder so
 * the creator can explicitly authorize the existing CardForge projects they want the
 * app to discover. Newly created CardForge files do not need this extra handoff.
 */
export const authorizeExistingGoogleDriveProjects = async (folderId: string, accountId: DriveAccount = null): Promise<number | null> => {
  if (!isGoogleDriveFileId(folderId)) throw new Error('The selected Google Drive folder is invalid.');
  const selectedItems = await pickGoogleDriveItems({
    title: 'Add existing CardForge projects from this folder',
    // Sets uploaded through drive.google.com may be typed as zip or binary; listing keeps only `.cardforge` names.
    mimeTypes: [GOOGLE_DRIVE_PROJECT_MIME_TYPE, ...GOOGLE_DRIVE_PROJECT_ALIAS_MIME_TYPES],
    includeFolders: false,
    selectFolders: false,
    multiselect: true,
    initialFolderId: folderId,
    ...(accountId ? { accountId } : {}),
  });
  if (!selectedItems) return null;
  notifyProjectLibraryChanged();
  return selectedItems.length;
};

export const chooseGoogleDriveProjectFolder = async (accountId: DriveAccount = null): Promise<GoogleDriveFolderSelection | null> => {
  const selectedItems = await pickGoogleDriveItems({
    title: 'Choose where CardForge projects live',
    mimeTypes: [GOOGLE_DRIVE_FOLDER_MIME_TYPE],
    includeFolders: true,
    selectFolders: true,
    // Folder selection is a destination change, so start from My Drive rather than
    // trapping the user inside the current CardForge destination (which may be empty,
    // moved, revoked, or read-only).
    initialFolderId: null,
    ...(accountId ? { accountId } : {}),
  });
  if (!selectedItems) return null;
  const selected = selectedItems[0];
  if (!selected || (selected.mimeType && selected.mimeType !== GOOGLE_DRIVE_FOLDER_MIME_TYPE)) {
    throw new Error('Choose a Google Drive folder rather than an individual file.');
  }
  const persisted = await persistSelectedFolder({
    id: selected.id,
    name: selected.name,
    resourceKey: selected.resourceKey,
  }, accountId);
  await finishDestinationChange(accountId);
  return persisted;
};

export const createGoogleDriveProjectFolder = async (name: string, accountId: DriveAccount = null): Promise<GoogleDriveFolderSelection> => {
  const response = await observeProviderBoundaryResponse('google_drive', 'folder_create', () => fetch('/api/project-sources/google-drive', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderName: name, ...(accountId ? { accountId } : {}) }),
  }));
  if (!response.ok) throw await readApiError(response, 'Unable to create a Google Drive folder for CardForge projects.');
  const created = await response.json() as GoogleDriveFolderSelection;
  await finishDestinationChange(accountId);
  return created;
};

/**
 * Choose the Sets folder from a prompt outside Locations. Narrow links then
 * offer the same "pick Sets already in it" step Locations does, because
 * drive.file can't see a folder's existing files until they are picked.
 */
export const chooseGoogleDriveFolderForSets = async (accountId: DriveAccount = null): Promise<{
  folder: GoogleDriveFolderSelection;
  existingAdded: number | null;
} | null> => {
  const folder = await chooseGoogleDriveProjectFolder(accountId);
  if (!folder) return null;
  const connection = await loadGoogleDriveConnection(accountId ?? null).catch(() => null);
  if (connection?.accessLevel === 'full') return { folder, existingAdded: null };
  try {
    return { folder, existingAdded: await authorizeExistingGoogleDriveProjects(folder.id, accountId) };
  } catch {
    // The folder is chosen either way; "Add existing projects" in Profile → Connected accounts can finish this.
    return { folder, existingAdded: null };
  }
};
