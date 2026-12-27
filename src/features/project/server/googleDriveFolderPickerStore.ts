import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import {
  GOOGLE_DRIVE_FOLDER_MIME_TYPE,
  GOOGLE_DRIVE_PROJECT_PROVIDER,
  getGoogleDriveAccessLevel,
  isGoogleDriveFileId,
  type GoogleDriveFolderSelection,
  type GoogleDrivePickerConfiguration,
} from '../model/googleDriveProject';
import {
  getGoogleDriveProjectStorageConfiguration,
  ProjectStorageProviderError,
} from './googleDriveProjectStore';
import { resolveGoogleDriveConnectionAccess } from './googleDriveConnectionAuthority';
import { getGoogleDriveScopePolicy } from './googleDriveAccessPolicy';
import { GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS, readGoogleProviderFailure } from './googleDriveBoundary';

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_DRIVE_API = 'https://www.googleapis.com/drive/v3';
const MAX_PROJECT_FOLDER_NAME_LENGTH = 120;

type PickerConnectionRow = {
  id: string;
  external_account_id: string;
  refresh_token_ciphertext: string;
  refresh_token_iv: string;
  refresh_token_auth_tag: string;
  granted_scopes: string[] | null;
  root_folder_id: string | null;
  root_folder_resource_key: string | null;
};

type GoogleDriveFolderMetadata = {
  id?: string;
  name?: string;
  mimeType?: string;
  driveId?: string;
  resourceKey?: string;
  trashed?: boolean;
  capabilities?: { canAddChildren?: boolean };
};

const PICKER_CONNECTION_COLUMNS = 'id,external_account_id,refresh_token_ciphertext,refresh_token_iv,refresh_token_auth_tag,granted_scopes,root_folder_id,root_folder_resource_key';

const requireStore = () => {
  const database = getSupabaseServerClient();
  if (!database) {
    throw new ProjectStorageProviderError('Project storage connections are not configured yet.', 503, { kind: 'unavailable' });
  }
  return database;
};

/** The link for one Google account, or the primary (oldest) link when none is named. */
const getPickerConnection = async (ownerUserId: string, accountId: string | null = null): Promise<PickerConnectionRow> => {
  const { data, error } = await requireStore()
    .from('cardforge_project_storage_connections')
    .select(PICKER_CONNECTION_COLUMNS)
    .eq('owner_user_id', ownerUserId)
    .eq('provider', GOOGLE_DRIVE_PROJECT_PROVIDER)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('Unable to load Google Drive connection for Picker:', error);
    throw new ProjectStorageProviderError('Unable to load the Google Drive connection.', 503, { kind: 'unavailable' });
  }
  const rows = Array.isArray(data) ? data as unknown as PickerConnectionRow[] : [];
  const wanted = accountId?.trim() ?? '';
  const row = wanted ? rows.find((candidate) => candidate.external_account_id === wanted) : rows[0];
  if (!row) {
    if (wanted) {
      throw new ProjectStorageProviderError('That Google account is no longer linked to CardForge. Link it again in Profile → Connected accounts.', 409, {
        kind: 'conflict',
        code: 'google_drive_account_not_linked',
      });
    }
    throw new ProjectStorageProviderError('Connect Google Drive before choosing a project folder.', 404, {
      kind: 'not_found',
      nextAction: 'Link Google Drive in Library → Locations.',
    });
  }
  return row;
};

const refreshPickerAccessToken = async (row: PickerConnectionRow): Promise<string> => {
  const config = getGoogleDriveProjectStorageConfiguration();
  if (!config.configured) {
    throw new ProjectStorageProviderError('Google Drive project storage is not configured yet.', 503, { kind: 'unavailable' });
  }
  const access = await resolveGoogleDriveConnectionAccess({
    row,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    tokenEndpoint: GOOGLE_TOKEN_ENDPOINT,
  });
  if (!access.ok) {
    if (access.failure.reconnectRequired) {
      await requireStore()
        .from('cardforge_project_storage_connections')
        .update({ status: 'error', status_note: 'Google authorization expired, was revoked, or is missing the required Drive permission.' })
        .eq('id', row.id);
    }
    throw new ProjectStorageProviderError(
      access.failure.message,
      access.failure.status,
      {
        kind: access.failure.kind,
        nextAction: access.failure.nextAction,
        retryable: access.failure.status === 429 || access.failure.status >= 500,
      },
    );
  }
  return access.accessToken;
};

const projectNumberFromOAuthClientId = (clientId: string): string => {
  const match = /^(\d{4,32})-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/u.exec(clientId.trim());
  if (!match?.[1]) {
    throw new ProjectStorageProviderError(
      'The configured Google OAuth client ID does not expose a usable Google Cloud project number.',
      503,
      {
        kind: 'unavailable',
        nextAction: 'CardForge owner must replace this environment with the intended Google OAuth web client before using Picker.',
      },
    );
  }
  return match[1];
};

const requirePickerEnvironment = () => {
  const contributorKey = process.env.CARDFORGE_GOOGLE_PICKER_API_KEY?.trim() ?? '';
  if (!contributorKey) {
    throw new ProjectStorageProviderError(
      'Google Drive folder picking is not configured yet: CARDFORGE_GOOGLE_PICKER_API_KEY.',
      503,
      { kind: 'unavailable' },
    );
  }
  const config = getGoogleDriveProjectStorageConfiguration();
  if (!config.configured) {
    throw new ProjectStorageProviderError('Google Drive project storage is not configured yet.', 503, { kind: 'unavailable' });
  }
  const appId = projectNumberFromOAuthClientId(config.clientId);
  const legacyConfiguredAppId = process.env.CARDFORGE_GOOGLE_CLOUD_PROJECT_NUMBER?.trim() ?? '';
  if (legacyConfiguredAppId && legacyConfiguredAppId !== appId) {
    console.warn('Ignoring mismatched CARDFORGE_GOOGLE_CLOUD_PROJECT_NUMBER; Picker now derives its App ID from the active OAuth client.');
  }
  return { contributorKey, appId };
};

const normalizeResourceKey = (value: string | null | undefined): string | null => {
  const normalized = value?.trim() ?? '';
  if (!normalized) return null;
  if (normalized.length > 255 || /[\u0000-\u001f\u007f]/u.test(normalized)) {
    throw new ProjectStorageProviderError('Google Drive returned an invalid resource key for that folder.', 400, { kind: 'invalid' });
  }
  return normalized;
};

const folderHeaders = (accessToken: string, folderId: string, resourceKey?: string | null): Record<string, string> => ({
  Authorization: `Bearer ${accessToken}`,
  ...(resourceKey ? { 'X-Goog-Drive-Resource-Keys': `${folderId}/${resourceKey}` } : {}),
});

const toFolderSelection = (folder: GoogleDriveFolderMetadata): GoogleDriveFolderSelection => {
  const verifiedId = folder.id ?? '';
  const name = folder.name?.trim() ?? '';
  if (!isGoogleDriveFileId(verifiedId) || folder.mimeType !== GOOGLE_DRIVE_FOLDER_MIME_TYPE || !name) {
    throw new ProjectStorageProviderError('Choose a Google Drive folder rather than an individual file.', 400, { kind: 'invalid' });
  }
  return {
    id: verifiedId,
    name: name.slice(0, 320),
    driveId: folder.driveId ?? null,
    resourceKey: folder.resourceKey?.trim() || null,
    canAddChildren: folder.capabilities?.canAddChildren !== false,
  };
};

const readDriveFolder = async ({
  accessToken,
  folderId,
  resourceKey = null,
}: {
  accessToken: string;
  folderId: string;
  resourceKey?: string | null;
}): Promise<GoogleDriveFolderMetadata> => {
  const url = new URL(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(folderId)}`);
  url.searchParams.set('fields', 'id,name,mimeType,driveId,resourceKey,trashed,capabilities(canAddChildren)');
  url.searchParams.set('supportsAllDrives', 'true');
  const response = await fetch(url, {
    headers: folderHeaders(accessToken, folderId, resourceKey),
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const failure = await readGoogleProviderFailure(response);
    throw new ProjectStorageProviderError(
      failure.providerMessage ? `Google Drive could not verify the selected project folder. ${failure.providerMessage}` : 'Google Drive could not verify the selected project folder.',
      failure.status,
      {
        kind: failure.kind,
        nextAction: failure.status === 404
          ? 'CardForge selected this folder in Google Picker, but the active OAuth app still cannot read it. The CardForge owner should verify the Picker API key belongs to the same Google Cloud project as the OAuth client.'
          : failure.nextAction,
      },
    );
  }
  const folder = await response.json() as GoogleDriveFolderMetadata;
  if (!folder.resourceKey && resourceKey) folder.resourceKey = resourceKey;
  if (folder.trashed === true) {
    throw new ProjectStorageProviderError('The selected Google Drive project folder is in Trash.', 404, {
      kind: 'not_found',
      nextAction: 'Restore the folder in Google Drive or choose another project folder.',
    });
  }
  return folder;
};

const persistFolder = async ({
  ownerUserId,
  row,
  folder,
}: {
  ownerUserId: string;
  row: PickerConnectionRow;
  folder: GoogleDriveFolderMetadata;
}): Promise<GoogleDriveFolderSelection> => {
  const selection = toFolderSelection(folder);
  const { error } = await requireStore()
    .from('cardforge_project_storage_connections')
    .update({
      root_folder_id: selection.id,
      root_folder_resource_key: normalizeResourceKey(selection.resourceKey),
      status: 'active',
      status_note: selection.canAddChildren === false ? 'This Drive folder is read-only for the connected account.' : '',
      last_verified_at: new Date().toISOString(),
    })
    .eq('id', row.id)
    .eq('owner_user_id', ownerUserId)
    .eq('provider', GOOGLE_DRIVE_PROJECT_PROVIDER);
  if (error) {
    console.error('Unable to save selected Google Drive project folder:', error);
    throw new ProjectStorageProviderError('CardForge could not remember the selected Google Drive folder.', 503, { kind: 'unavailable' });
  }
  return selection;
};

export const getGoogleDrivePickerConfiguration = async (
  ownerUserId: string,
  accountId: string | null = null,
): Promise<GoogleDrivePickerConfiguration> => {
  const row = await getPickerConnection(ownerUserId, accountId);
  if (getGoogleDriveAccessLevel(row.granted_scopes, getGoogleDriveScopePolicy()) === 'full') {
    // Google's Picker needs a browser-held access token. A full-Drive token
    // never leaves the server; full links browse through CardForge instead.
    throw new ProjectStorageProviderError('This Drive link browses through CardForge rather than Google’s file chooser.', 409, {
      kind: 'conflict',
      nextAction: 'Reload the page and choose from Drive again.',
    });
  }
  const accessToken = await refreshPickerAccessToken(row);
  const picker = requirePickerEnvironment();
  return {
    accessToken,
    contributorKey: picker.contributorKey,
    appId: picker.appId,
    initialFolderId: row.root_folder_id && isGoogleDriveFileId(row.root_folder_id) ? row.root_folder_id : null,
  };
};

export const getGoogleDriveSelectedProjectFolder = async (
  ownerUserId: string,
  accountId: string | null = null,
): Promise<GoogleDriveFolderSelection | null> => {
  const row = await getPickerConnection(ownerUserId, accountId);
  if (!row.root_folder_id) return null;
  if (!isGoogleDriveFileId(row.root_folder_id)) {
    throw new ProjectStorageProviderError('The selected Google Drive project folder id is invalid.', 409, { kind: 'conflict' });
  }
  const accessToken = await refreshPickerAccessToken(row);
  return toFolderSelection(await readDriveFolder({
    accessToken,
    folderId: row.root_folder_id,
    resourceKey: normalizeResourceKey(row.root_folder_resource_key),
  }));
};

export const selectGoogleDriveProjectFolder = async ({
  ownerUserId,
  accountId = null,
  folderId,
  resourceKey = null,
}: {
  ownerUserId: string;
  accountId?: string | null;
  folderId: string;
  resourceKey?: string | null;
}): Promise<GoogleDriveFolderSelection> => {
  if (!isGoogleDriveFileId(folderId)) {
    throw new ProjectStorageProviderError('The selected Google Drive folder id is invalid.', 400, { kind: 'invalid' });
  }
  const normalizedResourceKey = normalizeResourceKey(resourceKey);
  const row = await getPickerConnection(ownerUserId, accountId);
  const accessToken = await refreshPickerAccessToken(row);
  const folder = await readDriveFolder({
    accessToken,
    folderId,
    resourceKey: normalizedResourceKey,
  });
  return await persistFolder({ ownerUserId, row, folder });
};

export const createGoogleDriveProjectFolder = async ({
  ownerUserId,
  accountId = null,
  name,
}: {
  ownerUserId: string;
  accountId?: string | null;
  name: string;
}): Promise<GoogleDriveFolderSelection> => {
  const normalizedName = name.trim();
  if (!normalizedName || normalizedName.length > MAX_PROJECT_FOLDER_NAME_LENGTH || /[\u0000-\u001f\u007f]/u.test(normalizedName)) {
    throw new ProjectStorageProviderError(`Folder name must be between 1 and ${MAX_PROJECT_FOLDER_NAME_LENGTH} visible characters.`, 400, { kind: 'invalid' });
  }
  const row = await getPickerConnection(ownerUserId, accountId);
  const accessToken = await refreshPickerAccessToken(row);
  const url = new URL(`${GOOGLE_DRIVE_API}/files`);
  url.searchParams.set('fields', 'id,name,mimeType,driveId,resourceKey,capabilities(canAddChildren)');
  url.searchParams.set('supportsAllDrives', 'true');
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: normalizedName,
      mimeType: GOOGLE_DRIVE_FOLDER_MIME_TYPE,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const failure = await readGoogleProviderFailure(response);
    throw new ProjectStorageProviderError(
      failure.providerMessage ? `Google Drive could not create the project folder. ${failure.providerMessage}` : 'Google Drive could not create the project folder.',
      failure.status,
      { kind: failure.kind, nextAction: failure.nextAction },
    );
  }
  const folder = await response.json() as GoogleDriveFolderMetadata;
  return await persistFolder({ ownerUserId, row, folder });
};
