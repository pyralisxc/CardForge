import {
  GOOGLE_DRIVE_FOLDER_MIME_TYPE,
  GOOGLE_DRIVE_PROJECT_MIME_TYPE,
  getGoogleDriveAccessLevel,
  isCardForgeDriveProjectFile,
  isGoogleDriveFileId,
  type GoogleDriveBrowseItem,
  type GoogleDriveBrowsePage,
} from '../model/googleDriveProject';
import { getGoogleDriveScopePolicy } from './googleDriveAccessPolicy';
import { GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS } from './googleDriveBoundary';
import {
  GOOGLE_DRIVE_API,
  ProjectStorageProviderError,
  parseGoogleError,
  requireConnection,
} from './googleDriveProjectCore';

const BROWSE_PAGE_SIZE = 100;
const MAX_SEARCH_LENGTH = 80;
const MAX_CURSOR_LENGTH = 2048;

/** Set uploads Google may have typed as a zip or plain bytes; kept only when named `.cardforge`. */
const PROJECT_ALIAS_MIME_TYPES = ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'] as const;


type DriveListFile = {
  id?: string;
  name?: string;
  mimeType?: string;
  resourceKey?: string;
  modifiedTime?: string;
  trashed?: boolean;
};

const escapeQueryValue = (value: string) => value.replace(/\\/gu, '\\\\').replace(/'/gu, "\\'");

const invalid = (message: string) => new ProjectStorageProviderError(message, 400, { kind: 'invalid' });

/**
 * Full Drive access reaches every file the account can see. The caller's
 * allowlist (Sets plus the artwork and font types CardForge accepts) is what
 * keeps the browser to those, enforced here on the server rather than in the page.
 */
export const normalizeBrowseMimeTypes = (
  requested: readonly string[],
  allowedFileMimeTypes: readonly string[],
): string[] => {
  const allowed = new Set([GOOGLE_DRIVE_PROJECT_MIME_TYPE, ...allowedFileMimeTypes.map((value) => value.toLowerCase())]);
  return [...new Set(requested.map((value) => value.trim().toLowerCase()).filter((value) => allowed.has(value)))];
};

const toItem = (file: DriveListFile, wantedMimeTypes: ReadonlySet<string>): GoogleDriveBrowseItem | null => {
  const id = file.id?.trim() ?? '';
  const name = file.name?.trim() ?? '';
  const mimeType = file.mimeType?.trim().toLowerCase() ?? '';
  if (!id || !name || file.trashed) return null;
  const base = { id, name, resourceKey: file.resourceKey?.trim() || null, modifiedTime: file.modifiedTime ?? null };
  if (mimeType === GOOGLE_DRIVE_FOLDER_MIME_TYPE) return { ...base, mimeType, kind: 'folder' };
  if (wantedMimeTypes.has(GOOGLE_DRIVE_PROJECT_MIME_TYPE) && isCardForgeDriveProjectFile({ mimeType, name })) {
    return { ...base, mimeType: GOOGLE_DRIVE_PROJECT_MIME_TYPE, kind: 'file' };
  }
  if (wantedMimeTypes.has(mimeType)) return { ...base, mimeType, kind: 'file' };
  return null;
};

/**
 * One page of CardForge's own Drive browser. Only links granted full Drive
 * access, in an environment that allows it, may browse; narrow links use
 * Google's Picker instead.
 */
export const browseGoogleDrive = async ({
  ownerUserId,
  parent,
  cursor = null,
  mimeTypes,
  allowedFileMimeTypes,
  search = null,
}: {
  ownerUserId: string;
  parent: string;
  cursor?: string | null;
  mimeTypes: readonly string[];
  allowedFileMimeTypes: readonly string[];
  search?: string | null;
}): Promise<GoogleDriveBrowsePage> => {
  const { row, accessToken } = await requireConnection(ownerUserId);
  if (getGoogleDriveAccessLevel(row.granted_scopes, getGoogleDriveScopePolicy()) !== 'full') {
    throw new ProjectStorageProviderError('Browsing all of Drive needs full Drive access for this link.', 403, {
      kind: 'authorization',
      nextAction: 'Use Google’s file chooser, or allow full Drive access in Library → Locations.',
    });
  }
  if (cursor && cursor.length > MAX_CURSOR_LENGTH) throw invalid('That Drive page is no longer available. Open the folder again.');
  const wanted = normalizeBrowseMimeTypes(mimeTypes, allowedFileMimeTypes);
  const wantedSet = new Set(wanted);
  const headers = { Authorization: `Bearer ${accessToken}` };
  const request = async (url: URL) => {
    const response = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS) });
    if (!response.ok) throw await parseGoogleError(response, 'CardForge could not read that part of Google Drive.');
    return response.json() as Promise<Record<string, unknown>>;
  };

  if (parent === 'drives') {
    const url = new URL(`${GOOGLE_DRIVE_API}/drives`);
    url.searchParams.set('pageSize', String(BROWSE_PAGE_SIZE));
    url.searchParams.set('fields', 'nextPageToken,drives(id,name)');
    if (cursor) url.searchParams.set('pageToken', cursor);
    const payload = await request(url);
    const drives = Array.isArray(payload.drives) ? payload.drives as Array<{ id?: string; name?: string }> : [];
    return {
      items: drives.flatMap((drive) => drive.id && drive.name
        ? [{ id: drive.id, name: drive.name, mimeType: null, resourceKey: null, kind: 'drive' as const, modifiedTime: null }]
        : []),
      nextCursor: typeof payload.nextPageToken === 'string' && payload.nextPageToken ? payload.nextPageToken : null,
    };
  }

  const typeClauses = [
    `mimeType = '${GOOGLE_DRIVE_FOLDER_MIME_TYPE}'`,
    ...wanted.map((mimeType) => `mimeType = '${escapeQueryValue(mimeType)}'`),
    ...(wantedSet.has(GOOGLE_DRIVE_PROJECT_MIME_TYPE) ? PROJECT_ALIAS_MIME_TYPES.map((mimeType) => `mimeType = '${mimeType}'`) : []),
  ];
  const clauses = ['trashed = false', `(${typeClauses.join(' or ')})`];
  const url = new URL(`${GOOGLE_DRIVE_API}/files`);
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');
  const query = search?.trim() ?? '';
  if (query) {
    if (query.length > MAX_SEARCH_LENGTH) throw invalid('Search for a shorter name.');
    clauses.push(`name contains '${escapeQueryValue(query)}'`);
    url.searchParams.set('corpora', 'allDrives');
  } else if (parent === 'shared') {
    clauses.push('sharedWithMe = true');
    url.searchParams.set('corpora', 'user');
  } else if (parent === 'root') {
    clauses.push("'root' in parents");
    url.searchParams.set('corpora', 'user');
  } else if (parent.startsWith('drive:')) {
    const driveId = parent.slice('drive:'.length);
    if (!isGoogleDriveFileId(driveId)) throw invalid('That shared drive is not valid.');
    clauses.push(`'${driveId}' in parents`);
    url.searchParams.set('corpora', 'drive');
    url.searchParams.set('driveId', driveId);
  } else {
    if (!isGoogleDriveFileId(parent)) throw invalid('That Drive folder is not valid.');
    clauses.push(`'${parent}' in parents`);
    url.searchParams.set('corpora', 'allDrives');
  }
  url.searchParams.set('q', clauses.join(' and '));
  url.searchParams.set('orderBy', 'folder,name_natural');
  url.searchParams.set('pageSize', String(BROWSE_PAGE_SIZE));
  url.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,resourceKey,modifiedTime,trashed)');
  if (cursor) url.searchParams.set('pageToken', cursor);
  const payload = await request(url);
  const files = Array.isArray(payload.files) ? payload.files as DriveListFile[] : [];
  return {
    items: files.map((file) => toItem(file, wantedSet)).filter((item): item is GoogleDriveBrowseItem => item !== null),
    nextCursor: typeof payload.nextPageToken === 'string' && payload.nextPageToken ? payload.nextPageToken : null,
  };
};
