import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { getPublicAppUrl } from '@/infrastructure/http/publicUrl';
import type { BoundaryFailureKind } from '@/shared/boundaryFailure';
import {
  GOOGLE_DRIVE_PROJECT_PROVIDER,
  getGoogleDriveAccessLevel,
  getRequestedGoogleDriveScopes,
  isGoogleDriveFileId,
  type GoogleDriveProjectConnectionSummary,
} from '../model/googleDriveProject';
import { getGoogleDriveScopePolicy } from './googleDriveAccessPolicy';
import { MAX_PROJECT_PACKAGE_BYTES, MAX_PROJECT_PACKAGE_METADATA_BYTES } from '../model/projectPackage';
import { encryptProjectStorageToken } from './projectStorageTokenCrypto';
import { resolveGoogleDriveConnectionAccess, validateGoogleDriveStoredScopes } from './googleDriveConnectionAuthority';
import { GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS, readGoogleProviderFailure } from './googleDriveBoundary';


export const GOOGLE_AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
export const GOOGLE_DRIVE_API = 'https://www.googleapis.com/drive/v3';
export const GOOGLE_DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
export const GOOGLE_DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
export const GOOGLE_DRIVE_PROJECT_FIELDS = 'id,name,mimeType,version,headRevisionId,modifiedTime,size,parents,driveId,resourceKey,webViewLink,thumbnailLink,trashed,ownedByMe,capabilities(canDownload,canEdit,canModifyContent,canTrash,canDelete),appProperties';
export const GOOGLE_DRIVE_FOLDER_FIELDS = 'id,name,mimeType,driveId,resourceKey,trashed,capabilities(canAddChildren,canEdit)';
export const GOOGLE_DRIVE_PROJECT_APP_PROPERTY = 'cardforgeProject';
export const GOOGLE_DRIVE_PROJECT_REVISION_PROPERTY = 'cardforgeProjectRevision';
export const GOOGLE_DRIVE_WORK_ID_PROPERTY = 'cardforgeWorkId';
export const GOOGLE_DRIVE_PROJECT_VALUE = '1';
export const GOOGLE_DRIVE_LIST_PAGE_SIZE = 100;

export type ProjectStorageProviderErrorCode =
  | 'google_drive_disconnect_unconfirmed'
  | 'google_drive_offline_access_missing'
  | 'google_drive_scope_missing'
  | 'google_drive_account_not_linked'
  | 'google_drive_file_trashed';

export class ProjectStorageProviderError extends Error {
  status: number;
  kind?: BoundaryFailureKind;
  nextAction?: string;
  retryable?: boolean;
  code?: ProjectStorageProviderErrorCode;

  constructor(message: string, status = 500, options: { kind?: BoundaryFailureKind; nextAction?: string; retryable?: boolean; code?: ProjectStorageProviderErrorCode } = {}) {
    super(message);
    this.name = 'ProjectStorageProviderError';
    this.status = status;
    this.kind = options.kind;
    this.nextAction = options.nextAction;
    this.retryable = options.retryable;
    this.code = options.code;
  }
}

export type GoogleDriveConnectionRow = {
  id: string;
  owner_user_id: string;
  provider: typeof GOOGLE_DRIVE_PROJECT_PROVIDER;
  external_account_id: string;
  display_name: string;
  refresh_token_ciphertext: string;
  refresh_token_iv: string;
  refresh_token_auth_tag: string;
  granted_scopes: string[] | null;
  root_folder_id: string | null;
  root_folder_resource_key: string | null;
  status: 'active' | 'error';
  status_note: string;
  last_verified_at: string | null;
  created_at: string;
  updated_at: string;
};

export type GoogleTokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  id_token?: string;
  error?: string;
  error_description?: string;
};

export type GoogleUserInfo = {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
};

export type GoogleDriveFile = {
  id?: string;
  name?: string;
  mimeType?: string;
  version?: string;
  headRevisionId?: string;
  modifiedTime?: string;
  size?: string;
  parents?: string[];
  driveId?: string;
  resourceKey?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  trashed?: boolean;
  ownedByMe?: boolean;
  capabilities?: {
    canDownload?: boolean;
    canEdit?: boolean;
    canModifyContent?: boolean;
    canTrash?: boolean;
    canDelete?: boolean;
    canAddChildren?: boolean;
  };
  appProperties?: Record<string, string>;
};

export const CONNECTION_COLUMNS = 'id,owner_user_id,provider,external_account_id,display_name,refresh_token_ciphertext,refresh_token_iv,refresh_token_auth_tag,granted_scopes,root_folder_id,root_folder_resource_key,status,status_note,last_verified_at,created_at,updated_at';
export const MAX_ENCODED_PROJECT_BYTES = MAX_PROJECT_PACKAGE_BYTES + MAX_PROJECT_PACKAGE_METADATA_BYTES;

export const getGoogleDriveProjectStorageConfiguration = () => {
  const clientId = process.env.CARDFORGE_GOOGLE_STORAGE_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.CARDFORGE_GOOGLE_STORAGE_CLIENT_SECRET?.trim() ?? '';
  const encryptionKey = process.env.CARDFORGE_STORAGE_TOKEN_ENCRYPTION_KEY?.trim() ?? '';
  const redirectUri = `${getPublicAppUrl()}/api/project-sources/google-drive/callback`;
  const missing = [
    !clientId ? 'CARDFORGE_GOOGLE_STORAGE_CLIENT_ID' : null,
    !clientSecret ? 'CARDFORGE_GOOGLE_STORAGE_CLIENT_SECRET' : null,
    !encryptionKey ? 'CARDFORGE_STORAGE_TOKEN_ENCRYPTION_KEY' : null,
  ].filter((value): value is string => Boolean(value));
  return {
    configured: missing.length === 0,
    missing,
    clientId,
    clientSecret,
    redirectUri,
  };
};

export const requireConfiguration = () => {
  const config = getGoogleDriveProjectStorageConfiguration();
  if (!config.configured) {
    throw new ProjectStorageProviderError(
      `Google Drive project storage is not configured yet${config.missing.length ? `: ${config.missing.join(', ')}` : ''}.`,
      503,
      { kind: 'unavailable' },
    );
  }
  return config;
};

export const requireStore = () => {
  const database = getSupabaseServerClient();
  if (!database) throw new ProjectStorageProviderError('Project storage connections are not configured yet.', 503, { kind: 'unavailable' });
  return database;
};

export const parseGoogleError = async (response: Response, fallback: string): Promise<ProjectStorageProviderError> => {
  const failure = await readGoogleProviderFailure(response);
  return new ProjectStorageProviderError(failure.providerMessage ? `${fallback} ${failure.providerMessage}` : fallback, failure.status, {
    kind: failure.kind,
    nextAction: failure.nextAction,
  });
};

/**
 * Every Google account linked to one CardForge account, oldest first. The
 * oldest link is the primary one: it answers requests that name no account,
 * which keeps single-account callers working unchanged.
 */
export const listConnectionRows = async (ownerUserId: string): Promise<GoogleDriveConnectionRow[]> => {
  const { data, error } = await requireStore()
    .from('cardforge_project_storage_connections')
    .select(CONNECTION_COLUMNS)
    .eq('owner_user_id', ownerUserId)
    .eq('provider', GOOGLE_DRIVE_PROJECT_PROVIDER)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('Unable to read Google Drive project connections:', error);
    throw new ProjectStorageProviderError('Unable to read the Google Drive project connection.', 503, { kind: 'unavailable' });
  }
  return Array.isArray(data) ? data as unknown as GoogleDriveConnectionRow[] : [];
};

/** The link for one Google account (by its stable Google id), or the primary link when none is named. */
export const getConnectionRow = async (
  ownerUserId: string,
  accountId: string | null = null,
): Promise<GoogleDriveConnectionRow | null> => {
  const rows = await listConnectionRows(ownerUserId);
  const wanted = accountId?.trim() ?? '';
  if (wanted) return rows.find((row) => row.external_account_id === wanted) ?? null;
  return rows[0] ?? null;
};

export const toConnectionSummary = (
  row: GoogleDriveConnectionRow | null,
  configured = getGoogleDriveProjectStorageConfiguration().configured,
): GoogleDriveProjectConnectionSummary => {
  if (!configured) {
    return {
      provider: GOOGLE_DRIVE_PROJECT_PROVIDER,
      configured: false,
      connected: false,
      displayName: null,
      rootFolderId: null,
      status: 'unconfigured',
      statusNote: 'Google Drive project storage needs server configuration.',
      lastVerifiedAt: null,
    };
  }
  if (!row) {
    return {
      provider: GOOGLE_DRIVE_PROJECT_PROVIDER,
      configured: true,
      connected: false,
      displayName: null,
      rootFolderId: null,
      status: 'disconnected',
      statusNote: null,
      lastVerifiedAt: null,
    };
  }
  const policy = getGoogleDriveScopePolicy();
  const accessLevel = getGoogleDriveAccessLevel(row.granted_scopes, policy);
  return {
    provider: GOOGLE_DRIVE_PROJECT_PROVIDER,
    configured: true,
    connected: true,
    accountId: row.external_account_id,
    displayName: row.display_name,
    rootFolderId: row.root_folder_id,
    status: row.status,
    statusNote: row.status_note || null,
    lastVerifiedAt: row.last_verified_at,
    accessLevel,
    upgradeAvailable: policy.allowFull && accessLevel === 'file',
  };
};

export const getGoogleDriveProjectConnection = async (
  ownerUserId: string,
  accountId: string | null = null,
): Promise<GoogleDriveProjectConnectionSummary> => {
  const config = getGoogleDriveProjectStorageConfiguration();
  if (!config.configured) return toConnectionSummary(null, false);
  return toConnectionSummary(await getConnectionRow(ownerUserId, accountId), true);
};

/** Every linked Google account, primary first. Empty when none is linked or storage is not configured. */
export const listGoogleDriveProjectConnections = async (ownerUserId: string): Promise<GoogleDriveProjectConnectionSummary[]> => {
  const config = getGoogleDriveProjectStorageConfiguration();
  if (!config.configured) return [];
  return (await listConnectionRows(ownerUserId)).map((row) => toConnectionSummary(row, true));
};

/**
 * One Google screen: the account is preselected with `login_hint` and consent
 * is not forced after the first grant. Google returns a refresh token only
 * from a consent screen, so the callback retries once with `forceConsent`
 * when a grant comes back without offline access.
 */
/** Reconnects preselect the Google account that is already linked. */
export const getGoogleDriveConnectionLoginHint = async (ownerUserId: string, accountId: string | null = null): Promise<string | null> => {
  try {
    const row = await getConnectionRow(ownerUserId, accountId);
    const email = row?.display_name?.trim() ?? '';
    return email.includes('@') ? email : null;
  } catch {
    return null;
  }
};

export const buildGoogleDriveProjectAuthorizationUrl = (
  state: string,
  {
    loginHint = null,
    forceConsent = false,
    chooseAccount = false,
  }: { loginHint?: string | null; forceConsent?: boolean; chooseAccount?: boolean } = {},
): string => {
  const config = requireConfiguration();
  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', getRequestedGoogleDriveScopes(getGoogleDriveScopePolicy()).join(' '));
  url.searchParams.set('access_type', 'offline');
  // Adding another Google account shows Google's account chooser instead of
  // silently reusing the browser's signed-in account.
  const prompt = [chooseAccount ? 'select_account' : null, forceConsent ? 'consent' : null].filter(Boolean).join(' ');
  if (prompt) url.searchParams.set('prompt', prompt);
  const hint = loginHint?.trim() ?? '';
  if (hint && hint.length <= 320) url.searchParams.set('login_hint', hint);
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);
  return url.toString();
};

export const exchangeAuthorizationCode = async (code: string): Promise<GoogleTokenResponse> => {
  const config = requireConfiguration();
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ProjectStorageProviderError('Google authorization is temporarily unavailable.', 503, {
      kind: 'unavailable',
      nextAction: 'Retry connecting Google Drive later.',
    });
  }
  const payload = await response.json().catch(() => ({})) as GoogleTokenResponse;
  if (!response.ok || !payload.access_token) {
    throw new ProjectStorageProviderError(
      payload.error_description ? `Google authorization failed. ${payload.error_description}` : 'Google authorization failed.',
      401,
      { kind: 'authentication' },
    );
  }
  return payload;
};

export const fetchGoogleUserInfo = async (accessToken: string): Promise<GoogleUserInfo> => {
  const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await parseGoogleError(response, 'Google did not return the connected account identity.');
  return await response.json() as GoogleUserInfo;
};

export const resolveGoogleDriveRootOnConnect = async ({
  ownerUserId,
  externalAccountId,
  accessToken,
}: {
  ownerUserId: string;
  externalAccountId: string;
  accessToken: string;
}): Promise<{ rootFolderId: string | null; rootFolderResourceKey: string | null; status: 'active' | 'error'; statusNote: string }> => {
  const existing = await getConnectionRow(ownerUserId, externalAccountId);
  if (!existing) {
    return {
      rootFolderId: null,
      rootFolderResourceKey: null,
      status: 'active',
      statusNote: 'Choose or create a project folder before saving to Google Drive.',
    };
  }

  const rootFolderId = existing.root_folder_id?.trim() || null;
  const rootFolderResourceKey = existing.root_folder_resource_key?.trim() || null;
  if (!rootFolderId) {
    return {
      rootFolderId: null,
      rootFolderResourceKey: null,
      status: 'active',
      statusNote: 'Choose or create a project folder before saving to Google Drive.',
    };
  }
  if (!isGoogleDriveFileId(rootFolderId)) {
    return {
      rootFolderId,
      rootFolderResourceKey,
      status: 'error',
      statusNote: 'The previously selected Drive project folder has invalid saved metadata. Choose a project folder before saving.',
    };
  }

  try {
    const folder = await getDriveFolderMetadata({ accessToken, folderId: rootFolderId, resourceKey: rootFolderResourceKey });
    return {
      rootFolderId,
      rootFolderResourceKey: folder.resourceKey?.trim() || rootFolderResourceKey,
      status: 'active',
      statusNote: folder.capabilities?.canAddChildren === false
        ? 'This Drive folder is read-only for the connected account.'
        : '',
    };
  } catch (error) {
    console.warn('Google Drive reconnected, but the previous project folder could not be verified:', error);
    return {
      rootFolderId,
      rootFolderResourceKey,
      status: 'error',
      statusNote: 'Google Drive reconnected, but CardForge could not verify the previously selected project folder. Choose a project folder before saving.',
    };
  }
};

export const assertGoogleDriveLeastPrivilege = (grantedScopes: readonly string[] | null | undefined): void => {
  const failure = validateGoogleDriveStoredScopes(grantedScopes);
  if (!failure) return;
  throw new ProjectStorageProviderError(
    failure.message.replace('The connection cannot be used.', 'The connection was not saved.'),
    failure.status,
    { kind: failure.kind, nextAction: failure.nextAction, ...(failure.reconnectRequired ? { code: 'google_drive_scope_missing' as const } : {}) },
  );
};

export const connectGoogleDriveProjectStorage = async ({
  ownerUserId,
  code,
}: {
  ownerUserId: string;
  code: string;
}): Promise<GoogleDriveProjectConnectionSummary> => {
  if (!code.trim()) throw new ProjectStorageProviderError('Google authorization code is missing.', 400, { kind: 'invalid' });
  const tokens = await exchangeAuthorizationCode(code.trim());
  const grantedScopes = tokens.scope?.split(/\s+/gu).filter(Boolean) ?? [];
  assertGoogleDriveLeastPrivilege(grantedScopes);
  const userInfo = await fetchGoogleUserInfo(tokens.access_token!);
  const externalAccountId = userInfo.sub?.trim() ?? '';
  const displayName = userInfo.email?.trim() || userInfo.name?.trim() || 'Google Drive';
  if (!externalAccountId) {
    throw new ProjectStorageProviderError('Google did not return a stable account identifier.', 401, { kind: 'authentication' });
  }
  const refreshToken = tokens.refresh_token?.trim();
  if (!refreshToken) {
    throw new ProjectStorageProviderError(
      'Google did not return offline access for this connection. Reconnect Google Drive and approve access again.',
      409,
      { kind: 'conflict', code: 'google_drive_offline_access_missing' },
    );
  }
  const root = await resolveGoogleDriveRootOnConnect({
    ownerUserId,
    externalAccountId,
    accessToken: tokens.access_token!,
  });
  const encrypted = encryptProjectStorageToken(refreshToken);
  const now = new Date().toISOString();
  const { data, error } = await requireStore()
    .from('cardforge_project_storage_connections')
    .upsert({
      owner_user_id: ownerUserId,
      provider: GOOGLE_DRIVE_PROJECT_PROVIDER,
      external_account_id: externalAccountId,
      display_name: displayName.slice(0, 320),
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      refresh_token_auth_tag: encrypted.authTag,
      granted_scopes: grantedScopes,
      root_folder_id: root.rootFolderId,
      root_folder_resource_key: root.rootFolderResourceKey,
      status: root.status,
      status_note: root.statusNote,
      last_verified_at: now,
    }, { onConflict: 'owner_user_id,provider,external_account_id' })
    .select(CONNECTION_COLUMNS)
    .single();
  if (error || !data) {
    console.error('Unable to persist Google Drive project connection:', error);
    throw new ProjectStorageProviderError('CardForge could not save the Google Drive connection.', 503, { kind: 'unavailable' });
  }
  return toConnectionSummary(data as unknown as GoogleDriveConnectionRow, true);
};

export const refreshGoogleAccessToken = async (row: GoogleDriveConnectionRow): Promise<string> => {
  const config = requireConfiguration();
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
    throw new ProjectStorageProviderError(access.failure.message, access.failure.status, {
      kind: access.failure.kind,
      nextAction: access.failure.nextAction,
    });
  }
  return access.accessToken;
};

const accountNotLinked = () => new ProjectStorageProviderError(
  'That Google account is no longer linked to CardForge. Link it again in Profile → Connected accounts; nothing in Drive changed.',
  409,
  { kind: 'conflict', code: 'google_drive_account_not_linked', nextAction: 'Link the Google account again in Profile → Connected accounts.' },
);

export const requireConnection = async (
  ownerUserId: string,
  accountId: string | null = null,
): Promise<{ row: GoogleDriveConnectionRow; accessToken: string }> => {
  requireConfiguration();
  const row = await getConnectionRow(ownerUserId, accountId);
  if (!row) {
    if (accountId?.trim()) throw accountNotLinked();
    throw new ProjectStorageProviderError('Connect Google Drive before using it for CardForge projects.', 404, {
      kind: 'not_found',
      nextAction: 'Link Google Drive in Library → Locations.',
    });
  }
  assertGoogleDriveLeastPrivilege(row.granted_scopes);
  return { row, accessToken: await refreshGoogleAccessToken(row) };
};

export const requireSelectedRootFolderId = (row: GoogleDriveConnectionRow): string => {
  const folderId = row.root_folder_id?.trim() ?? '';
  if (!isGoogleDriveFileId(folderId)) {
    throw new ProjectStorageProviderError('Choose or create a Google Drive project folder before using Drive project files.', 409, {
      kind: 'conflict',
      nextAction: 'Choose an existing project folder or create a new one in Library → Locations.',
    });
  }
  return folderId;
};

export const folderHeaders = (accessToken: string, folderId: string, resourceKey?: string | null): Record<string, string> => ({
  Authorization: `Bearer ${accessToken}`,
  ...(resourceKey ? { 'X-Goog-Drive-Resource-Keys': `${folderId}/${resourceKey}` } : {}),
});

export const getDriveFolderMetadata = async ({
  accessToken,
  folderId,
  resourceKey = null,
}: {
  accessToken: string;
  folderId: string;
  resourceKey?: string | null;
}): Promise<GoogleDriveFile> => {
  const url = new URL(`${GOOGLE_DRIVE_API}/files/${encodeURIComponent(folderId)}`);
  url.searchParams.set('fields', GOOGLE_DRIVE_FOLDER_FIELDS);
  url.searchParams.set('supportsAllDrives', 'true');
  const response = await fetch(url, {
    headers: folderHeaders(accessToken, folderId, resourceKey),
    cache: 'no-store',
    signal: AbortSignal.timeout(GOOGLE_PROVIDER_REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw await parseGoogleError(response, 'CardForge could not read the selected Google Drive folder.');
  const folder = await response.json() as GoogleDriveFile;
  if (!folder.resourceKey && resourceKey) folder.resourceKey = resourceKey;
  if (folder.trashed === true) throw new ProjectStorageProviderError('The selected Google Drive project folder is in Trash.', 404, {
    kind: 'not_found',
    nextAction: 'Restore the folder in Google Drive or choose another project folder in Library → Locations.',
  });
  if (folder.mimeType !== GOOGLE_DRIVE_FOLDER_MIME_TYPE) throw new ProjectStorageProviderError('The configured Drive location is no longer a folder.', 409, { kind: 'conflict' });
  return folder;
};

