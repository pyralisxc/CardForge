import { NextResponse } from 'next/server';

import {
  inferBoundaryFailureKind,
  isRetryableBoundaryStatus,
  type BoundaryFailureKind,
  type BoundaryLimit,
} from '@/shared/boundaryFailure';
import type { MutationReceipt } from '@/shared/mutationReceipt';
import { scheduleOperationalErrorReport } from '@/infrastructure/observability/operationalAlerts';

export type ApiErrorCode =
  | 'revision_recovery_invalid'
  | 'revision_recovery_not_permitted'
  | 'revision_recovery_not_found'
  | 'revision_recovery_conflict'
  | 'revision_recovery_unavailable'
  | 'catalog_trash_invalid'
  | 'candidate_invalid'
  | 'candidate_not_found'
  | 'candidate_conflict'
  | 'candidate_unavailable'
  | 'catalog_trash_conflict'
  | 'catalog_trash_unavailable'
  | 'catalog_trash_not_found'
  | 'catalog_trash_not_permitted'
  | 'account_auth_unconfigured'
  | 'account_entitlement_unavailable'
  | 'account_tool_not_permitted'
  | 'analytics_unavailable'
  | 'billing_checkout_failed'
  | 'billing_plan_included_by_role'
  | 'billing_plan_change_failed'
  | 'billing_not_configured'
  | 'billing_portal_failed'
  | 'plan_prices_failed'
  | 'billing_status_unavailable'
  | 'support_checkout_failed'
  | 'support_checkout_unconfigured'
  | 'support_amount_invalid'
  | 'support_offering_invalid'
  | 'support_price_mismatch'
  | 'billing_webhook_invalid'
  | 'billing_webhook_unconfigured'
  | 'contact_request_failed'
  | 'contact_request_invalid'
  | 'contact_request_unavailable'
  | 'contributor_access_required'
  | 'contributor_access_unavailable'
  | 'experience_controls_conflict'
  | 'experience_controls_invalid'
  | 'experience_controls_unavailable'
  | 'google_drive_auth_required'
  | 'google_drive_disconnect_unconfirmed'
  | 'google_drive_account_not_linked'
  | 'google_drive_file_trashed'
  | 'google_drive_limit'
  | 'google_drive_not_permitted'
  | 'google_drive_project_conflict'
  | 'google_drive_project_invalid'
  | 'google_drive_project_not_found'
  | 'google_drive_project_too_large'
  | 'google_drive_unavailable'
  | 'internal_server_error'
  | 'invalid_json'
  | 'invalid_idempotency_key'
  | 'invalid_style_id'
  | 'invalid_style_payload'
  | 'invalid_template_id'
  | 'invalid_template_payload'
  | 'marketing_command_failed'
  | 'marketing_command_unavailable'
  | 'marketing_content_invalid'
  | 'marketing_content_unavailable'
  | 'mcp_allowance_invalid'
  | 'mcp_usage_unavailable'
  | 'payload_too_large'
  | 'rate_limited'
  | 'site_proposal_invalid'
  | 'site_proposal_retired'
  | 'site_proposal_unavailable'
  | 'owner_access_required'
  | 'owner_oauth_client_not_allowed'
  | 'owner_operations_conflict'
  | 'owner_operations_unavailable'
  | 'owner_request_invalid'
  | 'owner_account_invalid'
  | 'owner_account_unavailable'
  | 'owner_billing_unavailable'
  | 'owner_email_unavailable'
  | 'owner_activity_unavailable'
  | 'owner_people_unavailable'
  | 'owner_person_billing_active'
  | 'owner_person_billing_unverified'
  | 'owner_person_confirmation_required'
  | 'owner_person_invalid'
  | 'owner_person_protected'
  | 'owner_person_unavailable'
  | 'personal_library_invalid'
  | 'personal_library_is_local'
  | 'personal_library_not_found'
  | 'personal_library_unavailable'
  | 'pipeline_reaction_invalid'
  | 'pipeline_reaction_not_permitted'
  | 'pipeline_reaction_not_found'
  | 'pipeline_reaction_unavailable'
  | 'pipeline_request_invalid'
  | 'pipeline_limit'
  | 'pipeline_not_permitted'
  | 'pipeline_unavailable'
  | 'managed_raster_ineligible'
  | 'managed_raster_conflict'
  | 'managed_raster_review_unsupported'
  | 'pipeline_media_invalid'
  | 'pipeline_media_conflict'
  | 'pipeline_media_not_found'
  | 'pipeline_media_unavailable'
  | 'pipeline_source_evidence_invalid'
  | 'pipeline_source_evidence_conflict'
  | 'pipeline_source_evidence_not_found'
  | 'pipeline_source_evidence_unavailable'
  | 'pipeline_classification_invalid'
  | 'pipeline_classification_conflict'
  | 'pipeline_classification_not_found'
  | 'pipeline_classification_unavailable'
  | 'portrait_invalid'
  | 'portrait_unavailable'
  | 'website_edition_error'
  | 'website_edition_invalid'
  | 'website_edition_unavailable'
  | 'website_revision_conflict'
  | 'website_revision_invalid'
  | 'website_revision_unavailable'
  | 'site_media_invalid'
  | 'site_media_not_found'
  | 'site_media_unavailable'
  | 'site_configuration_invalid'
  | 'site_configuration_conflict'
  | 'site_configuration_unavailable'
  | 'social_publishing_unavailable'
  | 'roadmap_database_unavailable'
  | 'roadmap_item_unavailable'
  | 'roadmap_request_invalid'
  | 'roadmap_vote_failed'
  | 'service_unavailable'
  | 'sign_in_required'
  | 'saved_views_invalid'
  | 'saved_views_conflict'
  | 'saved_views_limit'
  | 'saved_views_unavailable'
  | 'stripe_checkout_url_missing'
  | 'stripe_portal_url_missing'
  | 'asset_library_unavailable'
  | 'style_library_unavailable'
  | 'style_review_conflict'
  | 'style_review_not_found'
  | 'studio_document_conflict'
  | 'studio_document_invalid'
  | 'studio_document_not_found'
  | 'studio_document_unavailable'
  | 'template_library_unavailable';

export interface ApiErrorBody {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    kind: BoundaryFailureKind;
    retryable: boolean;
    details?: string[];
    nextAction?: string;
    retryAfterSeconds?: number;
    limit?: BoundaryLimit;
  };
  correlationId: string;
}

export interface ApiErrorResponseOptions {
  details?: string[];
  kind?: BoundaryFailureKind;
  retryable?: boolean;
  nextAction?: string;
  retryAfterSeconds?: number;
  limit?: BoundaryLimit;
  headers?: HeadersInit;
}

export interface RateLimitErrorResponseOptions {
  retryAfterSeconds: number;
  nextAction?: string;
  resource?: string;
  maximum?: number;
  unit?: string;
}

const createCorrelationId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

export const createApiErrorResponse = (
  status: number,
  code: ApiErrorCode,
  message: string,
  detailsOrOptions?: string[] | ApiErrorResponseOptions,
) => {
  const options = Array.isArray(detailsOrOptions)
    ? { details: detailsOrOptions }
    : detailsOrOptions ?? {};
  const correlationId = createCorrelationId();
  const body: ApiErrorBody = {
    ok: false,
    error: {
      code,
      message,
      kind: options.kind ?? inferBoundaryFailureKind(status),
      retryable: options.retryable ?? isRetryableBoundaryStatus(status),
      ...(options.details && options.details.length > 0 ? { details: options.details } : {}),
      ...(options.nextAction ? { nextAction: options.nextAction } : {}),
      ...(options.retryAfterSeconds !== undefined ? { retryAfterSeconds: options.retryAfterSeconds } : {}),
      ...(options.limit ? { limit: options.limit } : {}),
    },
    correlationId,
  };

  if (status >= 500) {
    // The correlation id goes to the client; log it so a reported id can be found in runtime logs.
    console.error(`API error ${status} ${code} correlationId=${correlationId}: ${message}`);
    scheduleOperationalErrorReport({ source: 'api', code, status, message, correlationId });
  }

  const headers = new Headers(options.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('x-correlation-id', correlationId);
  if (options.retryAfterSeconds !== undefined) {
    headers.set('Retry-After', String(options.retryAfterSeconds));
  }

  return NextResponse.json(body, {
    status,
    headers,
  });
};

export const createRateLimitErrorResponse = (
  message: string,
  options: RateLimitErrorResponseOptions,
) => createApiErrorResponse(429, 'rate_limited', message, {
  kind: 'limit',
  retryable: true,
  retryAfterSeconds: options.retryAfterSeconds,
  nextAction: options.nextAction ?? 'Wait for the retry window, then try the same action again.',
  ...(options.resource && options.maximum !== undefined && options.unit
    ? { limit: { resource: options.resource, maximum: options.maximum, unit: options.unit } }
    : {}),
});

export const createNoStoreJsonResponse = <Body>(body: Body, init?: ResponseInit) => {
  const headers = new Headers(init?.headers);
  headers.set('Cache-Control', 'no-store');
  return NextResponse.json(body, {
    ...init,
    headers,
  });
};

/**
 * Respond with the shared mutation receipt. A committed write is a success even
 * when follow-up work produced warnings; an uncertain write uses the shared
 * error body (503) and carries the receipt so clients never mistake it for a
 * definite rejection.
 */
export const createMutationReceiptResponse = <Body extends Record<string, unknown>>(
  receipt: MutationReceipt,
  body: Body,
  uncertain: { code: ApiErrorCode; message: string; nextAction: string },
) => {
  if (receipt.outcome === 'committed') {
    return createNoStoreJsonResponse({ ok: true, ...body, receipt });
  }
  const correlationId = createCorrelationId();
  console.error(`API uncertain outcome 503 ${uncertain.code} correlationId=${correlationId}: ${uncertain.message}`);
  scheduleOperationalErrorReport({ source: 'api', code: uncertain.code, status: 503, message: uncertain.message, correlationId });
  return NextResponse.json({
    ok: false,
    error: {
      code: uncertain.code,
      message: uncertain.message,
      kind: 'unavailable',
      retryable: receipt.retryable,
      nextAction: uncertain.nextAction,
    },
    correlationId,
    ...body,
    receipt,
  }, {
    status: 503,
    headers: { 'Cache-Control': 'no-store', 'x-correlation-id': correlationId },
  });
};
