import { isGoogleDriveFileId } from './googleDriveProject';

const MAX_STATE_LENGTH = 4096;
export type DriveOpenState = { fileId: string; googleUserId: string | null };

/** Google's "Open with" state: `{ ids | exportIds, resourceKeys, action: 'open', userId }`. */
export const readDriveOpenState = (raw: string | null): DriveOpenState | null => {
  if (!raw || raw.length > MAX_STATE_LENGTH) return null;
  try {
    const value = JSON.parse(raw) as { ids?: unknown; exportIds?: unknown; action?: unknown; userId?: unknown };
    if (value.action !== 'open') return null;
    const ids = Array.isArray(value.ids) ? value.ids : Array.isArray(value.exportIds) ? value.exportIds : [];
    const fileId = typeof ids[0] === 'string' ? ids[0] : '';
    if (!isGoogleDriveFileId(fileId)) return null;
    const googleUserId = typeof value.userId === 'string' && /^\d{1,64}$/u.test(value.userId) ? value.userId : null;
    return { fileId, googleUserId };
  } catch {
    return null;
  }
};

/** Where Drive's "Open with CardForge" lands; a sign-in that returns here is opening a Drive file. */
export const DRIVE_OPEN_PATH = '/api/project-sources/google-drive/open';

export const isDriveOpenReturnPath = (path: string | null | undefined): boolean => (
  typeof path === 'string' && (path === DRIVE_OPEN_PATH || path.startsWith(`${DRIVE_OPEN_PATH}?`))
);

/** Said on sign-in and sign-up when someone arrives from Drive's "Open with". */
export const DRIVE_OPEN_SIGN_IN_LINE = 'Sign in or create a free account to open your file from Google Drive.';
