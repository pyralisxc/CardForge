import { getPublicAppUrl } from '@/infrastructure/http/publicUrl';
import {
  decodeCardForgeProjectPackage,
  hydrateCardForgeProjectSnapshot,
  ProjectPackageError,
} from '../lib/projectPackageCodec';
import {
  GOOGLE_DRIVE_PROJECT_MIME_TYPE,
  GOOGLE_DRIVE_PROJECT_PROVIDER,
  GOOGLE_DRIVE_PROJECT_ALIAS_MIME_TYPES,
  isCardForgeDriveProjectFile,
  isGoogleDriveFileId,
  createGoogleDriveProviderRevision,
  isGoogleDriveWorkId,
  hasGoogleDriveProjectRevisionConflict,
  type GoogleDriveProjectDownload,
  type GoogleDriveProjectListResult,
  type GoogleDriveProjectSummary,
  type GoogleDriveUploadCompletion,
  type GoogleDriveUploadPrepareResult,
  mergeGoogleDriveProjectLists,
} from '../model/googleDriveProject';
import {
  CARDFORGE_PROJECT_FILE_EXTENSION,
  isProjectPackageAssetId,
  normalizeProjectFileName,
  type ProjectDocumentV1,
} from '../model/projectPackage';
import { GOOGLE_PROVIDER_CONTENT_TIMEOUT_MS, GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS } from './googleDriveBoundary';
import {
  type GoogleDriveConnectionRow,
  type GoogleDriveFile,
  GOOGLE_DRIVE_API,
  GOOGLE_DRIVE_LIST_PAGE_SIZE,
  GOOGLE_DRIVE_PROJECT_APP_PROPERTY,
  GOOGLE_DRIVE_PROJECT_FIELDS,
  GOOGLE_DRIVE_PROJECT_REVISION_PROPERTY,
  GOOGLE_DRIVE_PROJECT_VALUE,
  GOOGLE_DRIVE_UPLOAD_API,
  GOOGLE_DRIVE_WORK_ID_PROPERTY,
  MAX_ENCODED_PROJECT_BYTES,
  ProjectStorageProviderError,
  assertGoogleDriveLeastPrivilege,
  folderHeaders,
  getDriveFolderMetadata,
  listConnectionRows,
  getGoogleDriveProjectStorageConfiguration,
  parseGoogleError,
  refreshGoogleAccessToken,
  requireConnection,
  requireSelectedRootFolderId,
  toConnectionSummary,
} from './googleDriveProjectCore';

/** Sets CardForge wrote, plus `.cardforge` uploads Google typed as zip or binary (filtered by name after listing). */
const GOOGLE_DRIVE_PROJECT_LISTING_MIME_QUERY = [
  GOOGLE_DRIVE_PROJECT_MIME_TYPE,
  ...GOOGLE_DRIVE_PROJECT_ALIAS_MIME_TYPES,
].map((mimeType) => `mimeType = '${mimeType}'`).join(' or ');

const normalizeDriveProjectName = (value: string): string => {
  const withoutExtension = value.replace(/\.cardforge$/iu, '');
  return `${normalizeProjectFileName(withoutExtension)}${CARDFORGE_PROJECT_FILE_EXTENSION}`;
};

const toProjectSummary = async (file: GoogleDriveFile): Promise<GoogleDriveProjectSummary | null> => {
  const fileId = file.id ?? '';
  const headRevisionId = file.headRevisionId;
  if (typeof headRevisionId !== 'string' || !headRevisionId.trim()) throw new ProjectStorageProviderError('Drive did not provide a binary content revision. Reload this file before saving; no write was attempted.', 503, { kind: 'unavailable' });
  const modifiedAt = file.modifiedTime ?? '';
  if (!isGoogleDriveFileId(fileId) || Number.isNaN(Date.parse(modifiedAt))) return null;
  const projectRevision = file.appProperties?.[GOOGLE_DRIVE_PROJECT_REVISION_PROPERTY] ?? null;
  const rawWorkId = file.appProperties?.[GOOGLE_DRIVE_WORK_ID_PROPERTY]?.trim() ?? '';
  const workId = isGoogleDriveWorkId(rawWorkId) ? rawWorkId : null;
  return {
    provider: GOOGLE_DRIVE_PROJECT_PROVIDER,
    fileId,
    name: normalizeDriveProjectName(file.name ?? 'CardForge Project'),
    providerRevision: await createGoogleDriveProviderRevision(headRevisionId),
    projectRevision: projectRevision && isProjectPackageAssetId(projectRevision) ? projectRevision : null,
    modifiedAt,
    size: Math.max(0, Number(file.size) || 0),
    webViewLink: file.webViewLink ?? null,
    thumbnailLink: file.thumbnailLink ?? null,
    workId,
    driveId: file.driveId ?? null,
    resourceKey: file.resourceKey ?? null,
    ownedByMe: file.ownedByMe === true,
    capabilities: {
      canDownload: file.capabilities?.canDownload === true,
      canEdit: file.capabilities?.canEdit === true,
      canModifyContent: file.capabilities?.canModifyContent === true,
      canTrash: file.capabilities?.canTrash === true,
      canDelete: file.capabilities?.canDelete === true,
    },
  };
};

const getDriveFileMetadata = async ({
  accessToken,
  fileId,
}: {
  accessToken: string;
  fileId: string;
}): Promise<GoogleDriveFile> => {
  if (!isGoogleDriveFileId(fileId)) throw new ProjectStorageProviderError('Google Drive project id is invalid.', 400, { kind: 'invalid' });
  const url = new URL(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}`);
  url.searchParams.set('fields', GOOGLE_DRIVE_PROJECT_FIELDS);
  url.searchParams.set('supportsAllDrives', 'true');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await parseGoogleError(response, 'CardForge could not read that Google Drive project.');
  return await response.json() as GoogleDriveFile;
};

/**
 * Folder listing boundary: a CardForge Set (exact MIME type, or a `.cardforge`
 * file that Google typed as zip/binary after an upload through drive.google.com)
 * whose parent is the linked folder. `cardforgeProject=1` is metadata written by
 * modern CardForge saves, but older valid packages predate that marker, so it is
 * not required. The package decoder remains authoritative before editable
 * content is opened.
 */
export const isGoogleDriveProjectFileInFolder = (
  file: Pick<GoogleDriveFile, 'mimeType' | 'parents' | 'name'>,
  rootFolderId: string,
): boolean => isCardForgeDriveProjectFile(file) && file.parents?.includes(rootFolderId) === true;

/**
 * Exact-file boundary for open, preview, save and delete. Since Dec 14 2026 a
 * Set is reachable wherever the linked account can reach it (a Drive "Open
 * with", a Shared with me file, a Set moved out of the linked folder), not only
 * inside the linked folder. Listing and creating new Sets stay folder-scoped.
 * Drive itself still decides which files the grant can reach.
 */
const assertCardForgeProjectFile = async (file: GoogleDriveFile): Promise<GoogleDriveProjectSummary> => {
  if (file.trashed === true) {
    throw new ProjectStorageProviderError('That Google Drive project is in Trash.', 404, {
      kind: 'not_found',
      code: 'google_drive_file_trashed',
      nextAction: 'Restore the project in Google Drive or open another copy.',
    });
  }
  const summary = await toProjectSummary(file);
  if (!summary || !isCardForgeDriveProjectFile(file)) {
    throw new ProjectStorageProviderError('That Google Drive file is not a CardForge project.', 404, { kind: 'not_found' });
  }
  return summary;
};

/** Edit access through an owning account first, then any account that can edit, then any that can read. */
const rankDriveFileAccess = (file: GoogleDriveFile): number => {
  const canEdit = file.capabilities?.canEdit === true && file.capabilities?.canModifyContent !== false;
  if (canEdit && file.ownedByMe === true) return 3;
  if (canEdit) return 2;
  return 1;
};

/**
 * One Set per Drive file. A request that names its Google account goes through
 * that account. One that names none (Drive "Open with" from an older binding,
 * agent tools, a library item) goes through the linked account with the best
 * access to that exact file, owner first. Trash and other per-file refusals
 * from the best account are reported as they are.
 */
const resolveGoogleDriveFileAccess = async ({
  ownerUserId,
  fileId,
  accountId = null,
}: {
  ownerUserId: string;
  fileId: string;
  accountId?: string | null;
}) => {
  if (accountId?.trim()) {
    const { row, accessToken } = await requireConnection(ownerUserId, accountId);
    return { row, accessToken, file: await getDriveFileMetadata({ accessToken, fileId }) };
  }
  const rows = await listConnectionRows(ownerUserId);
  if (rows.length <= 1) {
    const { row, accessToken } = await requireConnection(ownerUserId);
    return { row, accessToken, file: await getDriveFileMetadata({ accessToken, fileId }) };
  }
  let best: { row: GoogleDriveConnectionRow; accessToken: string; file: GoogleDriveFile; rank: number } | null = null;
  let firstError: unknown = null;
  for (const row of rows) {
    try {
      const { accessToken } = await requireConnection(ownerUserId, row.external_account_id);
      const file = await getDriveFileMetadata({ accessToken, fileId });
      const rank = rankDriveFileAccess(file);
      if (!best || rank > best.rank) best = { row, accessToken, file, rank };
      if (rank === 3) break;
    } catch (error) {
      firstError ??= error;
    }
  }
  if (!best) throw firstError ?? new ProjectStorageProviderError('No linked Google account can reach that Drive file.', 404, { kind: 'not_found' });
  return { row: best.row, accessToken: best.accessToken, file: best.file };
};

const getAuthorizedGoogleDriveProjectMetadata = async ({
  ownerUserId,
  fileId,
  accountId = null,
}: {
  ownerUserId: string;
  fileId: string;
  accountId?: string | null;
}) => {
  const { row, accessToken, file } = await resolveGoogleDriveFileAccess({ ownerUserId, fileId, accountId });
  const summary = await assertCardForgeProjectFile(file);
  return { row, accessToken, summary };
};

/**
 * Lightweight exact-file probe for an already open Drive-backed Set. This
 * reads provider metadata only; package bytes are downloaded only after the
 * client proves a newer clean revision should replace the browser projection.
 */
export const getGoogleDriveProjectSummary = async ({
  ownerUserId,
  fileId,
  accountId = null,
}: {
  ownerUserId: string;
  fileId: string;
  accountId?: string | null;
}): Promise<GoogleDriveProjectSummary> => {
  const { row, summary } = await getAuthorizedGoogleDriveProjectMetadata({ ownerUserId, fileId, accountId });
  return { ...summary, accountId: row.external_account_id };
};

export const listGoogleDriveProjectsPage = async ({
  ownerUserId,
  accountId = null,
  pageToken = null,
}: {
  ownerUserId: string;
  accountId?: string | null;
  pageToken?: string | null;
}): Promise<GoogleDriveProjectListResult> => {
  const config = getGoogleDriveProjectStorageConfiguration();
  if (!config.configured) {
    return { connection: toConnectionSummary(null, false), projects: [] };
  }
  const rows = await listConnectionRows(ownerUserId);
  const wanted = accountId?.trim() ?? '';
  const row = wanted ? rows.find((item) => item.external_account_id === wanted) ?? null : rows[0] ?? null;
  if (!row) return { connection: toConnectionSummary(null, true), projects: [] };
  // With several linked Google accounts the first page says so, so the browser
  // reads the others without an extra request when only one is linked.
  if (rows.length > 1 && !pageToken) {
    const page = await listGoogleDriveProjectsPageForRow({ row, pageToken });
    return { ...page, linkedAccountIds: rows.map((item) => item.external_account_id) };
  }
  return listGoogleDriveProjectsPageForRow({ row, pageToken });
};

const listGoogleDriveProjectsPageForRow = async ({
  row,
  pageToken,
}: {
  row: GoogleDriveConnectionRow;
  pageToken: string | null;
}): Promise<GoogleDriveProjectListResult> => {
  assertGoogleDriveLeastPrivilege(row.granted_scopes);
  if (!row.root_folder_id) {
    return {
      connection: toConnectionSummary(row, true),
      projects: [],
      nextPageToken: null,
    };
  }
  const rootFolderId = requireSelectedRootFolderId(row);
  const accessToken = await refreshGoogleAccessToken(row);
  const folder = await getDriveFolderMetadata({ accessToken, folderId: rootFolderId, resourceKey: row.root_folder_resource_key });
  const url = new URL(`${GOOGLE_DRIVE_API}/files`);
  url.searchParams.set('q', `'${rootFolderId}' in parents and trashed = false and (${GOOGLE_DRIVE_PROJECT_LISTING_MIME_QUERY})`);
  url.searchParams.set('spaces', 'drive');
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');
  if (folder.driveId) {
    url.searchParams.set('corpora', 'drive');
    url.searchParams.set('driveId', folder.driveId);
  }
  url.searchParams.set('pageSize', String(GOOGLE_DRIVE_LIST_PAGE_SIZE));
  url.searchParams.set('orderBy', 'modifiedTime desc');
  if (pageToken?.trim()) url.searchParams.set('pageToken', pageToken.trim());
  url.searchParams.set('fields', `nextPageToken,files(${GOOGLE_DRIVE_PROJECT_FIELDS})`);
  const response = await fetch(url, {
    headers: folderHeaders(accessToken, rootFolderId, row.root_folder_resource_key),
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await parseGoogleError(response, 'CardForge could not list Google Drive projects.');
  const payload = await response.json() as { files?: GoogleDriveFile[]; nextPageToken?: unknown };
  const projects = (await Promise.all((payload.files ?? [])
    .filter((file) => isGoogleDriveProjectFileInFolder(file, rootFolderId))
    .map(toProjectSummary)))
    .filter((summary): summary is GoogleDriveProjectSummary => Boolean(summary))
    .map((summary) => ({ ...summary, accountId: row.external_account_id }));
  return {
    connection: toConnectionSummary(row, true),
    projects,
    nextPageToken: typeof payload.nextPageToken === 'string' && payload.nextPageToken.trim()
      ? payload.nextPageToken
      : null,
  };
};

const listAllGoogleDriveProjectsForAccount = async (ownerUserId: string, accountId: string | null): Promise<GoogleDriveProjectListResult> => {
  let cursor: string | null = null;
  let connection: GoogleDriveProjectListResult['connection'] | null = null;
  const projects: GoogleDriveProjectListResult['projects'] = [];
  const seenCursors = new Set<string>();
  do {
    const page = await listGoogleDriveProjectsPage({ ownerUserId, accountId, pageToken: cursor });
    connection = page.connection;
    projects.push(...page.projects);
    const next = page.nextPageToken ?? null;
    if (!next || seenCursors.has(next)) cursor = null;
    else {
      seenCursors.add(next);
      cursor = next;
    }
  } while (cursor);
  if (!connection) throw new ProjectStorageProviderError('Google Drive did not return a project-library connection state.', 503, { kind: 'unavailable' });
  return { connection, projects, nextPageToken: null };
};

/**
 * The provider-facing MCP path needs the complete authorized list, not only
 * Drive's first page, across every linked Google account. A file two linked
 * accounts can reach appears once, through the account with the best access.
 */
export const listGoogleDriveProjects = async (ownerUserId: string): Promise<GoogleDriveProjectListResult> => {
  const rows = getGoogleDriveProjectStorageConfiguration().configured ? await listConnectionRows(ownerUserId) : [];
  if (rows.length <= 1) return await listAllGoogleDriveProjectsForAccount(ownerUserId, null);
  const results = await Promise.all(rows.map((row) => listAllGoogleDriveProjectsForAccount(ownerUserId, row.external_account_id)));
  return { connection: results[0]!.connection, projects: mergeGoogleDriveProjectLists(results.map((result) => result.projects)), nextPageToken: null };
};

export const getGoogleDriveProject = async ({
  ownerUserId,
  fileId,
  accountId = null,
  expectedProviderRevision,
}: {
  ownerUserId: string;
  fileId: string;
  accountId?: string | null;
  expectedProviderRevision?: string;
}): Promise<GoogleDriveProjectDownload & { document: ProjectDocumentV1 }> => {
  const { row, accessToken, summary } = await getAuthorizedGoogleDriveProjectMetadata({ ownerUserId, fileId, accountId });
  if (expectedProviderRevision && summary.providerRevision !== expectedProviderRevision) {
    throw new ProjectStorageProviderError('The connected project changed before its package was read. Refresh its exact provider revision before inspecting it.', 409, { kind: 'conflict' });
  }
  if (summary.capabilities && !summary.capabilities.canDownload) {
    throw new ProjectStorageProviderError('Your current Drive role cannot download this project.', 403, { kind: 'authorization', nextAction: 'Ask the Drive owner for file access or choose another project.' });
  }
  if (summary.size > MAX_ENCODED_PROJECT_BYTES) {
    throw new ProjectStorageProviderError('That Google Drive project exceeds CardForge’s safe portable-project size limit.', 413, { kind: 'limit' });
  }
  const mediaUrl = new URL(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}`);
  mediaUrl.searchParams.set('alt', 'media');
  mediaUrl.searchParams.set('supportsAllDrives', 'true');
  const response = await fetch(mediaUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_CONTENT_TIMEOUT_MS),
  });
  if (!response.ok) throw await parseGoogleError(response, 'CardForge could not download that Google Drive project.');
  const contentLength = Number(response.headers.get('content-length')) || 0;
  if (contentLength > MAX_ENCODED_PROJECT_BYTES) {
    throw new ProjectStorageProviderError('That Google Drive project exceeds CardForge’s safe portable-project size limit.', 413, { kind: 'limit' });
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength <= 0 || buffer.byteLength > MAX_ENCODED_PROJECT_BYTES) {
    throw new ProjectStorageProviderError('The Google Drive project is empty or too large to open safely.', 413, { kind: 'limit' });
  }
  const bytes = new Uint8Array(buffer);
  let snapshot;
  try {
    snapshot = await decodeCardForgeProjectPackage(bytes);
  } catch (error) {
    throw new ProjectStorageProviderError(
      error instanceof ProjectPackageError ? error.message : 'The Google Drive file is not a readable CardForge project.',
      409,
      { kind: 'conflict' },
    );
  }
  if (summary.projectRevision && summary.projectRevision !== snapshot.manifest.projectRevision) {
    throw new ProjectStorageProviderError('The Google Drive project metadata does not match the project package revision.', 409, { kind: 'conflict' });
  }
  return {
    summary: { ...summary, accountId: row.external_account_id, projectRevision: snapshot.manifest.projectRevision },
    bytes,
    document: hydrateCardForgeProjectSnapshot(snapshot),
  };
};

/** Private disposable preview; never downloads/imports the editable package. */
export const getGoogleDriveProjectThumbnail = async ({
  ownerUserId,
  fileId,
  accountId = null,
}: { ownerUserId: string; fileId: string; accountId?: string | null }) => {
  const { accessToken, file } = await resolveGoogleDriveFileAccess({ ownerUserId, fileId, accountId });
  await assertCardForgeProjectFile(file);
  if (!file.thumbnailLink) throw new ProjectStorageProviderError('This Drive document has no preview yet.', 404, { kind: 'not_found' });
  const url = new URL(file.thumbnailLink);
  if (url.protocol !== 'https:' || url.username || url.password || url.port
    || !(url.hostname === 'drive.google.com' || url.hostname.endsWith('.googleusercontent.com'))) {
    throw new ProjectStorageProviderError('Drive returned an unsupported preview location.', 503, { kind: 'unavailable' });
  }
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw await parseGoogleError(response, 'The Drive preview is unavailable. The document can still be opened.');
  const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType) || !response.body) {
    throw new ProjectStorageProviderError('Drive returned an unreadable preview image.', 503, { kind: 'unavailable' });
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new ProjectStorageProviderError('The Drive preview exceeds the safe image limit.', 413, { kind: 'limit' });
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return { bytes: Buffer.concat(chunks), mimeType };
};

export const prepareGoogleDriveProjectUpload = async ({
  ownerUserId,
  name,
  size,
  projectRevision,
  fileId = null,
  expectedProviderRevision = null,
  expectedProjectRevision = null,
  expectedAccountId = null,
  expectedFolderId = null,
  workId = null,
  thumbnail = null,
}: {
  ownerUserId: string;
  name: string;
  size: number;
  projectRevision: string;
  fileId?: string | null;
  expectedProviderRevision?: string | null;
  expectedProjectRevision?: string | null;
  expectedAccountId?: string | null;
  expectedFolderId?: string | null;
  workId?: string | null;
  thumbnail?: string | null;
}): Promise<GoogleDriveUploadPrepareResult> => {
  if (!Number.isInteger(size) || size <= 0 || size > MAX_ENCODED_PROJECT_BYTES) {
    throw new ProjectStorageProviderError('The CardForge project is empty or exceeds the safe portable-project size limit.', 413, { kind: 'limit' });
  }
  if (!isProjectPackageAssetId(projectRevision)) {
    throw new ProjectStorageProviderError('The CardForge project revision is invalid.', 400, { kind: 'invalid' });
  }
  if (thumbnail && (!/^[A-Za-z0-9_-]+$/.test(thumbnail) || thumbnail.length > 2_796_203
    || !Buffer.from(thumbnail, 'base64url').subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))) {
    throw new ProjectStorageProviderError('The Drive preview must be a PNG no larger than 2 MB.', 400, { kind: 'invalid' });
  }
  // A Set saves through the Google account it belongs to. An update that names
  // no account (agent tools) goes through the linked account with edit access,
  // owner first; a new Set without one goes to the primary account's folder.
  const resolved = fileId && !expectedAccountId?.trim()
    ? await resolveGoogleDriveFileAccess({ ownerUserId, fileId })
    : { ...(await requireConnection(ownerUserId, expectedAccountId)), file: null };
  const { row, accessToken } = resolved;
  // Updating an existing Set needs no linked folder; creating one (or a checked move) does.
  const rootFolderId = fileId && !expectedFolderId ? row.root_folder_id?.trim() ?? '' : requireSelectedRootFolderId(row);
  if (expectedFolderId && rootFolderId !== expectedFolderId) {
    throw new ProjectStorageProviderError('The selected Google Drive folder changed. Review the destination before moving; browser work was left unchanged.', 409, { kind: 'conflict' });
  }
  const normalizedName = normalizeDriveProjectName(name);
  const requestedWorkId = workId?.trim() ?? '';
  if (requestedWorkId && !isGoogleDriveWorkId(requestedWorkId)) {
    throw new ProjectStorageProviderError('The CardForge work id is invalid.', 400, { kind: 'invalid' });
  }
  let effectiveWorkId = requestedWorkId || null;
  let requestUrl: URL;
  let method: 'POST' | 'PATCH';
  let metadata: Record<string, unknown>;
  let rootFolderResourceKey: string | null = null;

  if (fileId) {
    const current = resolved.file ?? await getDriveFileMetadata({ accessToken, fileId });
    const currentSummary = await assertCardForgeProjectFile(current);
    if (currentSummary.capabilities && (!currentSummary.capabilities.canEdit || !currentSummary.capabilities.canModifyContent)) {
      throw new ProjectStorageProviderError('Your current Drive role is read-only for this project.', 403, { kind: 'authorization', nextAction: 'Ask the Drive owner for edit access or use Save as new in a writable folder.' });
    }
    effectiveWorkId = effectiveWorkId ?? currentSummary.workId;
    if (hasGoogleDriveProjectRevisionConflict({
      currentProviderRevision: currentSummary.providerRevision,
      currentProjectRevision: currentSummary.projectRevision,
      expectedProviderRevision,
      expectedProjectRevision,
    })) {
      throw new ProjectStorageProviderError(
        expectedProviderRevision && expectedProjectRevision
          ? 'The Drive content revision differs from this saved binding. Refresh a clean working copy before saving, or use Save as new to preserve local changes.'
          : 'Updating a Google Drive project requires the exact provider and CardForge revisions previously read.',
        409,
        { kind: 'conflict' },
      );
    }
    requestUrl = new URL(`${GOOGLE_DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}`);
    method = 'PATCH';
    metadata = {
      mimeType: GOOGLE_DRIVE_PROJECT_MIME_TYPE,
      appProperties: {
        [GOOGLE_DRIVE_PROJECT_APP_PROPERTY]: GOOGLE_DRIVE_PROJECT_VALUE,
        [GOOGLE_DRIVE_PROJECT_REVISION_PROPERTY]: projectRevision,
        ...(effectiveWorkId ? { [GOOGLE_DRIVE_WORK_ID_PROPERTY]: effectiveWorkId } : {}),
      },
    };
  } else {
    rootFolderResourceKey = row.root_folder_resource_key?.trim() || null;
    const folder = await getDriveFolderMetadata({
      accessToken,
      folderId: rootFolderId,
      resourceKey: rootFolderResourceKey,
    });
    if (folder.capabilities?.canAddChildren !== true) {
      throw new ProjectStorageProviderError('Your current Drive role cannot add files to this folder.', 403, { kind: 'authorization', nextAction: 'Choose a writable Drive folder or ask its owner for content-manager/editor access.' });
    }
    requestUrl = new URL(`${GOOGLE_DRIVE_UPLOAD_API}/files`);
    method = 'POST';
    metadata = {
      name: normalizedName,
      mimeType: GOOGLE_DRIVE_PROJECT_MIME_TYPE,
      parents: [rootFolderId],
      appProperties: {
        [GOOGLE_DRIVE_PROJECT_APP_PROPERTY]: GOOGLE_DRIVE_PROJECT_VALUE,
        [GOOGLE_DRIVE_PROJECT_REVISION_PROPERTY]: projectRevision,
        ...(effectiveWorkId ? { [GOOGLE_DRIVE_WORK_ID_PROPERTY]: effectiveWorkId } : {}),
      },
    };
  }
  requestUrl.searchParams.set('uploadType', 'resumable');
  requestUrl.searchParams.set('supportsAllDrives', 'true');
  if (thumbnail) metadata.contentHints = { thumbnail: { mimeType: 'image/png', image: thumbnail } };
  requestUrl.searchParams.set('fields', GOOGLE_DRIVE_PROJECT_FIELDS);
  const response = await fetch(requestUrl, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Origin: getPublicAppUrl(),
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': GOOGLE_DRIVE_PROJECT_MIME_TYPE,
      'X-Upload-Content-Length': String(size),
      ...(rootFolderResourceKey ? { 'X-Goog-Drive-Resource-Keys': `${rootFolderId}/${rootFolderResourceKey}` } : {}),
    },
    body: JSON.stringify(metadata),
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await parseGoogleError(response, 'CardForge could not prepare the Google Drive project upload.');
  const uploadSessionUrl = response.headers.get('location') ?? '';
  if (!uploadSessionUrl.startsWith('https://www.googleapis.com/')) {
    throw new ProjectStorageProviderError('Google Drive did not return a valid resumable upload session.', 503, { kind: 'unavailable' });
  }
  return {
    uploadSessionUrl,
    accountId: row.external_account_id,
    provider: GOOGLE_DRIVE_PROJECT_PROVIDER,
    fileId,
    name: normalizedName,
    projectRevision,
    workId: effectiveWorkId,
  };
};

const unknownDriveCommit = () => new ProjectStorageProviderError(
  'Google Drive may have saved this revision, but CardForge did not receive a usable commit receipt.',
  503,
  { kind: 'unavailable', retryable: false, nextAction: 'Do not repeat save_work. Read the connected file’s current revision and compare it with this working document before another reviewed commit.' },
);

const parseServerUploadCompletion = async (response: Response): Promise<GoogleDriveUploadCompletion> => {
  let result: GoogleDriveUploadCompletion;
  try { result = await response.json() as GoogleDriveUploadCompletion; } catch { throw unknownDriveCommit(); }
  if (!result || typeof result !== 'object' || !isGoogleDriveFileId(result.id) || typeof result.headRevisionId !== 'string' || !result.headRevisionId.trim()) {
    throw unknownDriveCommit();
  }
  return result;
};

const nextServerResumableOffset = (rangeHeader: string | null, totalBytes: number): number => {
  if (!rangeHeader) return 0;
  const match = /^bytes=0-(\d+)$/u.exec(rangeHeader.trim());
  if (!match) throw unknownDriveCommit();
  const lastByte = Number(match[1]);
  if (!Number.isSafeInteger(lastByte) || lastByte < 0 || lastByte >= totalBytes) throw unknownDriveCommit();
  return lastByte + 1;
};

const serverUploadRequest = async ({
  uploadSessionUrl,
  body,
  contentRange,
}: {
  uploadSessionUrl: string;
  body: Blob | null;
  contentRange: string;
}): Promise<Response> => await fetch(uploadSessionUrl, {
  method: 'PUT',
  headers: {
    ...(body ? {
      'Content-Type': GOOGLE_DRIVE_PROJECT_MIME_TYPE,
      'Content-Length': String(body.size),
    } : { 'Content-Length': '0' }),
    'Content-Range': contentRange,
  },
  ...(body ? { body } : {}),
  cache: 'no-store',
  signal: AbortSignal.timeout(GOOGLE_PROVIDER_CONTENT_TIMEOUT_MS),
});

const completeServerUpload = async ({
  uploadSessionUrl,
  blob,
}: {
  uploadSessionUrl: string;
  blob: Blob;
}): Promise<GoogleDriveUploadCompletion> => {
  let response: Response;
  try {
    response = await serverUploadRequest({
      uploadSessionUrl,
      body: blob,
      contentRange: `bytes 0-${blob.size - 1}/${blob.size}`,
    });
  } catch {
    response = new Response(null, { status: 503 });
  }
  if (response.ok) {
    try {
      return await parseServerUploadCompletion(response);
    } catch {
      response = new Response(null, { status: 503 });
    }
  }
  if (response.status !== 308 && response.status < 500) {
    throw await parseGoogleError(response, 'CardForge could not finish the Google Drive project upload.');
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let statusResponse: Response;
    try {
      statusResponse = await serverUploadRequest({
        uploadSessionUrl,
        body: null,
        contentRange: `bytes */${blob.size}`,
      });
    } catch {
      continue;
    }
    if (statusResponse.ok) return await parseServerUploadCompletion(statusResponse);
    if (statusResponse.status === 404) throw unknownDriveCommit();
    if (statusResponse.status !== 308) {
      if (statusResponse.status >= 500) continue;
      throw await parseGoogleError(statusResponse, 'CardForge could not recover the interrupted Google Drive upload.');
    }

    const offset = nextServerResumableOffset(statusResponse.headers.get('Range'), blob.size);
    if (offset >= blob.size) continue;
    const remaining = blob.slice(offset);
    let resumeResponse: Response;
    try {
      resumeResponse = await serverUploadRequest({
        uploadSessionUrl,
        body: remaining,
        contentRange: `bytes ${offset}-${blob.size - 1}/${blob.size}`,
      });
    } catch {
      continue;
    }
    if (resumeResponse.ok) return await parseServerUploadCompletion(resumeResponse);
    if (resumeResponse.status === 308 || resumeResponse.status >= 500) continue;
    throw await parseGoogleError(resumeResponse, 'CardForge could not resume the interrupted Google Drive upload.');
  }
  throw unknownDriveCommit();
};

export const updateGoogleDriveProjectFromServer = async ({
  ownerUserId,
  fileId,
  name,
  blob,
  projectRevision,
  expectedProviderRevision,
  expectedProjectRevision,
}: {
  ownerUserId: string;
  fileId: string;
  name: string;
  blob: Blob;
  projectRevision: string;
  expectedProviderRevision: string;
  expectedProjectRevision: string;
}): Promise<GoogleDriveProjectSummary> => {
  const plan = await prepareGoogleDriveProjectUpload({
    ownerUserId,
    name,
    size: blob.size,
    projectRevision,
    fileId,
    expectedProviderRevision,
    expectedProjectRevision,
  });
  const completed = await completeServerUpload({ uploadSessionUrl: plan.uploadSessionUrl, blob });
  const summary = await toProjectSummary({
    id: completed.id,
    name: completed.name,
    mimeType: GOOGLE_DRIVE_PROJECT_MIME_TYPE,
    version: completed.version,
    headRevisionId: completed.headRevisionId,
    modifiedTime: completed.modifiedTime ?? new Date().toISOString(),
    size: completed.size ?? String(blob.size),
    webViewLink: completed.webViewLink,
    capabilities: { canDownload: true, canEdit: true, canModifyContent: true, canTrash: true, canDelete: true },
    appProperties: completed.appProperties ?? {
      [GOOGLE_DRIVE_PROJECT_APP_PROPERTY]: GOOGLE_DRIVE_PROJECT_VALUE,
      [GOOGLE_DRIVE_PROJECT_REVISION_PROPERTY]: projectRevision,
      ...(plan.workId ? { [GOOGLE_DRIVE_WORK_ID_PROPERTY]: plan.workId } : {}),
    },
  });
  if (!summary) throw unknownDriveCommit();
  return { ...summary, projectRevision };
};

export const deleteGoogleDriveProject = async ({
  ownerUserId,
  fileId,
  expectedProviderRevision,
  expectedProjectRevision,
  expectedAccountId,
}: {
  ownerUserId: string;
  fileId: string;
  expectedProviderRevision: string;
  expectedProjectRevision: string;
  expectedAccountId?: string;
}): Promise<GoogleDriveProjectSummary> => {
  const { accessToken, file: current } = await resolveGoogleDriveFileAccess({ ownerUserId, fileId, accountId: expectedAccountId ?? null });
  const summary = await assertCardForgeProjectFile(current);
  if (summary.capabilities && !summary.capabilities.canTrash) {
    throw new ProjectStorageProviderError('Your current Drive role cannot move this project to Trash.', 403, {
      kind: 'authorization',
      nextAction: 'Ask the Drive owner or organizer to remove it, or keep the source file and remove only the CardForge browser copy.',
    });
  }
  if (summary.providerRevision !== expectedProviderRevision || summary.projectRevision !== expectedProjectRevision) {
    throw new ProjectStorageProviderError('The Google Drive project changed after it was loaded. Reload it before moving it to Trash.', 409, { kind: 'conflict' });
  }
  const trashUrl = new URL(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}`);
  trashUrl.searchParams.set('supportsAllDrives', 'true');
  trashUrl.searchParams.set('fields', GOOGLE_DRIVE_PROJECT_FIELDS);
  const response = await fetch(trashUrl, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trashed: true }),
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await parseGoogleError(response, 'CardForge could not move that Google Drive project to Trash.');
  return summary;
};

export {
  ProjectStorageProviderError,
  getGoogleDriveProjectStorageConfiguration,
  parseGoogleError,
  getGoogleDriveProjectConnection,
  listGoogleDriveProjectConnections,
  buildGoogleDriveProjectAuthorizationUrl,
  connectGoogleDriveProjectStorage,
  getGoogleDriveConnectionLoginHint,
} from './googleDriveProjectCore';
export * from './googleDriveDisconnect';
