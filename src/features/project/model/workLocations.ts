export const WORK_LOCATION_IDS = ['device', 'google-drive', 'local-folder'] as const;
export type WorkLocationId = typeof WORK_LOCATION_IDS[number];

export const DEFAULT_WORK_LOCATION_PREFERENCE = 'default-work-location';

/**
 * The saved default. Drive names the Google account and its email when several
 * can be linked; a bare 'google-drive' (saved before that) means the first-linked
 * account.
 */
export interface DefaultWorkLocation {
  id: WorkLocationId;
  driveAccountId: string | null;
  driveAccountEmail: string | null;
}

export const readDefaultWorkLocationPreference = (value: unknown): DefaultWorkLocation | null => {
  const id = WORK_LOCATION_IDS.find((candidate) => candidate === value);
  if (id) return { id, driveAccountId: null, driveAccountEmail: null };
  if (!value || typeof value !== 'object' || (value as { location?: unknown }).location !== 'google-drive') return null;
  const accountId = (value as { accountId?: unknown }).accountId;
  const email = (value as { email?: unknown }).email;
  return {
    id: 'google-drive',
    driveAccountId: typeof accountId === 'string' && accountId.trim() ? accountId.trim() : null,
    driveAccountEmail: typeof email === 'string' && email.includes('@') ? email : null,
  };
};

export const toDefaultWorkLocationPreference = (
  id: WorkLocationId,
  drive: { accountId?: string | null; email?: string | null } = {},
): WorkLocationId | { location: 'google-drive'; accountId: string; email: string | null } => (
  id === 'google-drive' && drive.accountId
    ? { location: 'google-drive', accountId: drive.accountId, email: drive.email ?? null }
    : id
);

interface DriveConnectionLike {
  connected: boolean;
  rootFolderId: string | null;
  status: string;
  statusNote: string | null;
  displayName: string | null;
}

/** What a save dialog needs to know about the Drive link to save there or offer to set it up. */
export const getDriveLocationState = (connection: DriveConnectionLike | null | undefined) => ({
  driveConnected: Boolean(connection?.connected && connection.rootFolderId),
  driveLinked: connection?.connected === true,
  // Folder problems are reviewed elsewhere; only an authorization failure asks for a reconnect here.
  driveNeedsReconnect: connection?.connected === true && connection.status === 'error' && !/folder/iu.test(connection.statusNote ?? ''),
  driveLinkedEmail: connection?.connected ? connection.displayName : null,
});

export interface WorkLocationCapability {
  id: WorkLocationId;
  label: string;
  available: boolean;
  reason: string | null;
  create: boolean;
  read: boolean;
  write: boolean;
  remove: boolean;
  revisionSafe: boolean;
  serverReachable: boolean;
}

export interface WorkLocationContext {
  signedIn: boolean;
  canUseProjectFiles: boolean;
  driveConnected: boolean;
  localFolderSupported: boolean;
}

export const getWorkLocationCapabilities = ({
  signedIn,
  canUseProjectFiles,
  driveConnected,
  localFolderSupported,
}: WorkLocationContext): WorkLocationCapability[] => [
  {
    id: 'device', label: 'Browser storage', available: true, reason: null,
    create: true, read: true, write: true, remove: true, revisionSafe: false, serverReachable: false,
  },
  {
    id: 'google-drive', label: 'Google Drive', available: canUseProjectFiles && signedIn && driveConnected,
    reason: !canUseProjectFiles ? 'Connected project locations are temporarily unavailable for this account.' : !signedIn ? 'Sign in before saving to Google Drive.' : !driveConnected ? 'Connect Google Drive in Locations first.' : null,
    create: canUseProjectFiles && signedIn && driveConnected, read: canUseProjectFiles && signedIn && driveConnected, write: canUseProjectFiles && signedIn && driveConnected,
    remove: canUseProjectFiles && signedIn && driveConnected, revisionSafe: true, serverReachable: true,
  },
  {
    id: 'local-folder', label: 'Local project folder', available: canUseProjectFiles && localFolderSupported,
    reason: !canUseProjectFiles ? 'Portable Set locations are temporarily unavailable for this account.' : localFolderSupported ? null : 'Direct folder access is not supported by this browser.',
    create: canUseProjectFiles && localFolderSupported, read: canUseProjectFiles && localFolderSupported, write: canUseProjectFiles && localFolderSupported,
    remove: false, revisionSafe: false, serverReachable: false,
  },
];

export const normalizeDefaultWorkLocation = (
  value: unknown,
  capabilities: readonly WorkLocationCapability[],
): WorkLocationId => {
  const requested = readDefaultWorkLocationPreference(value)?.id;
  if (requested && capabilities.some((capability) => capability.id === requested && capability.available && capability.create)) return requested;
  return capabilities.find((capability) => capability.available && capability.create)?.id ?? 'device';
};

export const canTransferWork = ({
  source,
  destination,
  capabilities,
}: {
  source: WorkLocationId;
  destination: WorkLocationId;
  capabilities: readonly WorkLocationCapability[];
}): boolean => {
  if (source === destination) return false;
  const sourceCapability = capabilities.find((capability) => capability.id === source);
  const destinationCapability = capabilities.find((capability) => capability.id === destination);
  return Boolean(sourceCapability?.available && sourceCapability.read && destinationCapability?.available && destinationCapability.create);
};

export const canMoveWork = ({
  source,
  destination,
  capabilities,
}: {
  source: WorkLocationId;
  destination: WorkLocationId;
  capabilities: readonly WorkLocationCapability[];
}): boolean => {
  // Drive v3 source deletion has no proven atomic revision condition here.
  // Keep the remote original; an explicit provider delete is a separate decision.
  if (source === 'google-drive') return false;
  const sourceCapability = capabilities.find((capability) => capability.id === source);
  return canTransferWork({ source, destination, capabilities }) && Boolean(sourceCapability?.remove);
};
