export const GOOGLE_DRIVE_PROJECT_PROVIDER = 'google-drive' as const;
export const GOOGLE_DRIVE_PROJECT_MIME_TYPE = 'application/vnd.cardforge.project+zip';
export const GOOGLE_DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
export const GOOGLE_DRIVE_ROOT_FOLDER_NAME = 'CardForge';
export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/** Restricted full-Drive scope. Allowed only where the environment's access policy says `full`. */
export const GOOGLE_DRIVE_FULL_SCOPE = 'https://www.googleapis.com/auth/drive';
/** Lets Drive offer "Open with CardForge"; grants no file access by itself. */
export const GOOGLE_DRIVE_INSTALL_SCOPE = 'https://www.googleapis.com/auth/drive.install';
export const GOOGLE_DRIVE_IDENTITY_SCOPES = ['openid', 'email'] as const;
export const GOOGLE_DRIVE_PROJECT_FILE_EXTENSION = '.cardforge';
const GOOGLE_DRIVE_SCOPE_PREFIX = 'https://www.googleapis.com/auth/drive';

/**
 * One Drive connection, two access levels. `file` (drive.file) reaches only
 * files the user picked or CardForge created; `full` (drive) reaches the
 * linked account's whole Drive. The level is a capability of the link, chosen
 * per environment, never a second Drive feature.
 */
export type GoogleDriveAccessLevel = 'file' | 'full';

export interface GoogleDriveScopePolicy {
  /** Whether this environment may request and accept the full `drive` scope. */
  allowFull: boolean;
  /** Whether this environment requests `drive.install` for Drive's "Open with". */
  openWith: boolean;
}

export const NARROW_GOOGLE_DRIVE_SCOPE_POLICY: GoogleDriveScopePolicy = Object.freeze({ allowFull: false, openWith: false });

export const getAllowedGoogleDriveScopes = (policy: GoogleDriveScopePolicy): string[] => [
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_DRIVE_INSTALL_SCOPE,
  ...(policy.allowFull ? [GOOGLE_DRIVE_FULL_SCOPE] : []),
];

export const getRequestedGoogleDriveScopes = (policy: GoogleDriveScopePolicy): string[] => [
  ...GOOGLE_DRIVE_IDENTITY_SCOPES,
  policy.allowFull ? GOOGLE_DRIVE_FULL_SCOPE : GOOGLE_DRIVE_FILE_SCOPE,
  ...(policy.openWith ? [GOOGLE_DRIVE_INSTALL_SCOPE] : []),
];

/** Drive scopes Google granted that this environment's policy does not allow. Fail closed. */
export const getUnexpectedGoogleDriveScopes = (
  scopes: readonly string[],
  policy: GoogleDriveScopePolicy = NARROW_GOOGLE_DRIVE_SCOPE_POLICY,
): string[] => {
  const allowed = new Set(getAllowedGoogleDriveScopes(policy));
  return [...new Set(scopes
    .map((scope) => scope.trim())
    .filter((scope) => scope.startsWith(GOOGLE_DRIVE_SCOPE_PREFIX) && !allowed.has(scope)))]
    .sort();
};

/** Exact scope match on a list of granted scopes (never a substring test). */
const hasScope = (scopes: readonly string[] | null | undefined, scope: string): boolean => (
  (scopes ?? []).some((granted) => granted === scope)
);

export const hasRequiredGoogleDriveScope = (
  scopes: readonly string[],
  policy: GoogleDriveScopePolicy = NARROW_GOOGLE_DRIVE_SCOPE_POLICY,
): boolean => hasScope(scopes, GOOGLE_DRIVE_FILE_SCOPE) || (policy.allowFull && hasScope(scopes, GOOGLE_DRIVE_FULL_SCOPE));

export const getGoogleDriveAccessLevel = (
  scopes: readonly string[] | null | undefined,
  policy: GoogleDriveScopePolicy = NARROW_GOOGLE_DRIVE_SCOPE_POLICY,
): GoogleDriveAccessLevel => (policy.allowFull && hasScope(scopes, GOOGLE_DRIVE_FULL_SCOPE) ? 'full' : 'file');

/**
 * A Drive file is a CardForge Set when CardForge wrote it (exact MIME type) or
 * when it carries the `.cardforge` extension, which covers Sets uploaded
 * through drive.google.com that Google typed as zip or binary. The package
 * decoder stays authoritative before anything is opened for editing.
 */
/** Types Google may give a `.cardforge` file uploaded outside CardForge. */
export const GOOGLE_DRIVE_PROJECT_ALIAS_MIME_TYPES: readonly string[] = [
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
];

export const isCardForgeDriveProjectFile = (file: { mimeType?: string | null; name?: string | null }): boolean => {
  const mimeType = file.mimeType?.trim().toLowerCase() ?? '';
  if (mimeType === GOOGLE_DRIVE_PROJECT_MIME_TYPE) return true;
  return GOOGLE_DRIVE_PROJECT_ALIAS_MIME_TYPES.includes(mimeType)
    && typeof file.name === 'string'
    && file.name.trim().toLowerCase().endsWith(GOOGLE_DRIVE_PROJECT_FILE_EXTENSION);
};

export interface GoogleDriveProjectConnectionSummary {
  provider: typeof GOOGLE_DRIVE_PROJECT_PROVIDER;
  configured: boolean;
  connected: boolean;
  /** Stable connected Google identity; separate from the display name. */
  accountId?: string | null;
  displayName: string | null;
  rootFolderId: string | null;
  status: 'active' | 'error' | 'unconfigured' | 'disconnected';
  statusNote: string | null;
  lastVerifiedAt: string | null;
  /** What the link can reach. Absent when not connected. */
  accessLevel?: GoogleDriveAccessLevel;
  /** The environment allows full access but this link was granted narrow access. */
  upgradeAvailable?: boolean;
}

export interface GoogleDriveProjectCapabilities {
  canDownload: boolean;
  canEdit: boolean;
  canModifyContent: boolean;
  canTrash: boolean;
  canDelete: boolean;
}

export interface GoogleDriveProjectSummary {
  accountId?: string;
  /** Browser projection only: exact provider binding, never portable workId. */
  localWorkId?: string;
  provider: typeof GOOGLE_DRIVE_PROJECT_PROVIDER;
  fileId: string;
  name: string;
  providerRevision: string;
  projectRevision: string | null;
  modifiedAt: string;
  size: number;
  webViewLink: string | null;
  /** Short-lived provider thumbnail URL when Drive authorizes one for this binary. */
  thumbnailLink?: string | null;
  workId: string | null;
  /** Present when the native file belongs to a Workspace shared drive. */
  driveId?: string | null;
  resourceKey?: string | null;
  capabilities?: GoogleDriveProjectCapabilities;
  /** True when the Google account this summary was read through owns the file. */
  ownedByMe?: boolean;
}

const driveProjectAccessRank = (project: GoogleDriveProjectSummary): number => {
  const canEdit = project.capabilities ? project.capabilities.canEdit && project.capabilities.canModifyContent : true;
  if (canEdit && project.ownedByMe) return 3;
  if (canEdit) return 2;
  return 1;
};

/**
 * One Set per Drive file: when two linked Google accounts reach the same file,
 * keep the summary read through the account with the best access (owner with
 * edit access first, then edit access, then read). Newest first.
 */
export const mergeGoogleDriveProjectLists = (lists: readonly (readonly GoogleDriveProjectSummary[])[]): GoogleDriveProjectSummary[] => {
  const byFile = new Map<string, GoogleDriveProjectSummary>();
  for (const list of lists) {
    for (const project of list) {
      const previous = byFile.get(project.fileId);
      if (!previous || driveProjectAccessRank(project) > driveProjectAccessRank(previous)) byFile.set(project.fileId, project);
    }
  }
  return [...byFile.values()].sort((left, right) => Date.parse(right.modifiedAt) - Date.parse(left.modifiedAt));
};

export interface GoogleDriveFolderSelection {
  id: string;
  name: string;
  driveId?: string | null;
  resourceKey?: string | null;
  canAddChildren?: boolean;
}

export interface GoogleDriveProjectListResult {
  connection: GoogleDriveProjectConnectionSummary;
  projects: GoogleDriveProjectSummary[];
  /** Verified active destination when the provider connection is healthy. */
  selectedFolder?: GoogleDriveFolderSelection | null;
  /** Native Drive cursor. Clients may follow it until no page remains. */
  nextPageToken?: string | null;
  /** With several linked Google accounts: each account's link, folder and any read failure, primary first. */
  accounts?: GoogleDriveLinkedAccountState[];
  /** Set on a first page when several Google accounts are linked: every linked account, primary first. */
  linkedAccountIds?: string[];
}

export interface GoogleDriveLinkedAccountState {
  connection: GoogleDriveProjectConnectionSummary;
  selectedFolder: GoogleDriveFolderSelection | null;
  error?: string;
}

export interface GoogleDrivePickerConfiguration {
  accessToken: string;
  contributorKey: string;
  appId: string;
  initialFolderId: string | null;
}

/** Where CardForge's own Drive browser is looking. */
export type GoogleDriveBrowseParent = 'root' | 'shared' | 'drives' | `drive:${string}` | string;

export interface GoogleDriveBrowseItem {
  id: string;
  name: string;
  mimeType: string | null;
  resourceKey: string | null;
  kind: 'folder' | 'file' | 'drive';
  modifiedTime: string | null;
}

export interface GoogleDriveBrowsePage {
  items: GoogleDriveBrowseItem[];
  nextCursor: string | null;
}

export interface GoogleDriveUploadPrepareResult {
  accountId?: string;
  uploadSessionUrl: string;
  provider: typeof GOOGLE_DRIVE_PROJECT_PROVIDER;
  fileId: string | null;
  name: string;
  projectRevision: string;
  workId: string | null;
}

export interface GoogleDriveUploadCompletion {
  id: string;
  name: string;
  version: string;
  parents?: string[];
  headRevisionId?: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export interface GoogleDriveProjectDownload {
  summary: GoogleDriveProjectSummary;
  bytes: Uint8Array;
}

export const isGoogleDriveFileId = (value: string): boolean => /^[A-Za-z0-9_-]{8,255}$/u.test(value);

export const isGoogleDriveProviderRevision = (value: string): boolean => /^head:[a-f0-9]{64}$/u.test(value);

/** Native content identity, bounded to the existing 80-character storage contract. */
export const createGoogleDriveProviderRevision = async (headRevisionId: string): Promise<string> => {
  if (!headRevisionId || !headRevisionId.trim()) throw new Error('Drive did not return its binary content head revision.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(headRevisionId));
  return 'head:' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const isGoogleDriveWorkId = (value: string): boolean => {
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= 128 && !/[\u0000-\u001f]/u.test(normalized);
};

export const hasGoogleDriveProjectRevisionConflict = ({
  currentProviderRevision,
  currentProjectRevision,
  expectedProviderRevision,
  expectedProjectRevision,
}: {
  currentProviderRevision: string;
  currentProjectRevision: string | null;
  expectedProviderRevision: string | null;
  expectedProjectRevision: string | null;
}): boolean => (
  !expectedProviderRevision
  || !expectedProjectRevision
  || currentProviderRevision !== expectedProviderRevision
  || currentProjectRevision !== expectedProjectRevision
);
