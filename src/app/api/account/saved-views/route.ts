import { getCurrentCardforgeEntitlement } from '@/features/account/server';
import {
  SavedViewsStoreError,
  applyAccountSavedViewsOperation,
  readAccountSavedViews,
  readSavedViewsOperation,
} from '@/features/storage-management/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import { parseJsonBodyWithLimit } from '@/infrastructure/http/apiValidation';

export const dynamic = 'force-dynamic';

const SAVED_VIEWS_REQUEST_MAX_BYTES = 128 * 1024;

// Saved views live in a small table, not Clerk user metadata: metadata has no
// compare-and-swap and shares a small size budget with other account data.

const signedInOwner = async () => {
  const entitlement = await getCurrentCardforgeEntitlement();
  return entitlement.isSignedIn && entitlement.accountUserId ? entitlement.accountUserId : null;
};

const toErrorResponse = (error: unknown) => {
  if (error instanceof SavedViewsStoreError) {
    if (error.kind === 'limit') return createApiErrorResponse(413, 'saved_views_limit', error.message, { kind: 'limit' });
    if (error.kind === 'invalid') return createApiErrorResponse(400, 'saved_views_invalid', error.message, { kind: 'invalid' });
    if (error.kind === 'conflict') return createApiErrorResponse(409, 'saved_views_conflict', error.message, { kind: 'conflict', retryable: true });
  }
  console.error('Saved views request failed:', error);
  return createApiErrorResponse(503, 'saved_views_unavailable', 'Saved views are unavailable right now. Nothing was changed.', { kind: 'unavailable', retryable: true });
};

/** Returns the signed-in account's own saved views and which account they belong to. */
export async function GET() {
  try {
    const owner = await signedInOwner();
    if (!owner) return createApiErrorResponse(401, 'sign_in_required', 'Sign in to see saved views from your account.');
    return createNoStoreJsonResponse(await readAccountSavedViews(owner));
  } catch (error) {
    return toErrorResponse(error);
  }
}

/**
 * Applies one change ({ expectedOwnerId, operation }). A tab still showing
 * another account is refused, so it can never write into this account's list.
 */
export async function POST(request: Request) {
  try {
    const owner = await signedInOwner();
    if (!owner) return createApiErrorResponse(401, 'sign_in_required', 'Sign in to change saved views in your account.');
    const parsed = await parseJsonBodyWithLimit(request, SAVED_VIEWS_REQUEST_MAX_BYTES);
    if (!parsed.ok) {
      return parsed.code === 'payload_too_large'
        ? createApiErrorResponse(413, 'saved_views_limit', 'That change is too large to save.', { kind: 'limit' })
        : createApiErrorResponse(400, 'saved_views_invalid', parsed.message, { kind: 'invalid' });
    }
    const body = parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data as Record<string, unknown> : {};
    if (body.expectedOwnerId !== owner) {
      return createApiErrorResponse(409, 'saved_views_conflict', 'You are signed in to a different account in another tab. Reload this page before changing saved views.', { kind: 'conflict' });
    }
    const operation = readSavedViewsOperation(body.operation);
    if (!operation) return createApiErrorResponse(400, 'saved_views_invalid', 'That saved-views change could not be read.', { kind: 'invalid' });
    return createNoStoreJsonResponse(await applyAccountSavedViewsOperation(owner, operation));
  } catch (error) {
    return toErrorResponse(error);
  }
}
