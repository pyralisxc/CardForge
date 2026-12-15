import { getCurrentCardforgeEntitlement } from '@/features/account/server';
import { ProjectStorageProviderError } from '@/features/project/server';
import { createApiErrorResponse, type ApiErrorCode } from '@/infrastructure/http/apiResponses';
import { parseJsonBodyWithLimit, STUDIO_CONTENT_MAX_JSON_BODY_BYTES } from '@/infrastructure/http/apiValidation';

export const getGoogleDriveProjectAccount = async () => {
  const entitlement = await getCurrentCardforgeEntitlement();
  if (!entitlement.isSignedIn || !entitlement.accountUserId) {
    throw new ProjectStorageProviderError('Sign in to connect or use Google Drive project storage.', 401, { kind: 'authentication' });
  }
  return { ownerUserId: entitlement.accountUserId, entitlement };
};

export const parseGoogleDriveProjectJson = async (request: Request) => {
  const parsed = await parseJsonBodyWithLimit(request, STUDIO_CONTENT_MAX_JSON_BODY_BYTES);
  if (!parsed.ok) {
    throw new ProjectStorageProviderError(parsed.message, parsed.code === 'payload_too_large' ? 413 : 400, {
      kind: parsed.code === 'payload_too_large' ? 'limit' : 'invalid',
    });
  }
  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    throw new ProjectStorageProviderError('Google Drive project request body must be a JSON object.', 400, { kind: 'invalid' });
  }
  return parsed.data as Record<string, unknown>;
};

/**
 * The linked Google account a request is for (its Google profile id). Absent
 * means the CardForge account's first linked Google account.
 */
export const readGoogleDriveAccountId = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  const accountId = typeof value === 'string' ? value.trim() : '';
  if (!accountId) return null;
  if (accountId.length > 255 || /[\u0000-\u001f\u007f\s]/u.test(accountId)) {
    throw new ProjectStorageProviderError('The Google account id is invalid.', 400, { kind: 'invalid' });
  }
  return accountId;
};

const PASS_THROUGH_CODES = new Set<ApiErrorCode>([
  'google_drive_disconnect_unconfirmed',
  'google_drive_account_not_linked',
  'google_drive_file_trashed',
]);

export const toGoogleDriveProjectErrorResponse = (error: unknown, fallback: string) => {
  if (error instanceof ProjectStorageProviderError) {
    const code: ApiErrorCode = error.code && PASS_THROUGH_CODES.has(error.code as ApiErrorCode)
      ? error.code as ApiErrorCode
      : error.status === 401
      ? 'google_drive_auth_required'
      : error.status === 403
        ? error.kind === 'limit' ? 'google_drive_limit' : 'google_drive_not_permitted'
      : error.status === 404
        ? 'google_drive_project_not_found'
        : error.status === 409
          ? 'google_drive_project_conflict'
          : error.status === 413
            ? 'google_drive_project_too_large'
            : error.status === 429
              ? 'rate_limited'
            : error.status >= 500
              ? 'google_drive_unavailable'
              : 'google_drive_project_invalid';
    return createApiErrorResponse(error.status, code, error.message, {
      kind: error.kind,
      nextAction: error.nextAction,
      retryable: error.retryable,
    });
  }
  console.error(fallback, error);
  return createApiErrorResponse(500, 'google_drive_unavailable', fallback, { kind: 'unavailable' });
};
