import { clerkClient } from '@clerk/nextjs/server';

import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import { getBillingConfigStatusWithCatalog } from '@/features/billing/server/planCatalogServer';
import { findExistingClerkUserIds } from '@/features/billing/server';
import {
  buildOwnerBillingSnapshot,
  listStripeCheckoutHistory,
  listStripeRefunds,
  listStripeSubscriptions,
  getBillingLedgerMetrics,
  listBillingAttentionEvents,
} from '@/features/billing/server';
import {
  clearOwnerBillingHistory,
  getOwnerBillingHistorySettings,
  OwnerBillingSettingsStoreError,
  updateOwnerBillingHistoryLimit,
} from '@/features/billing/server';
import { getCurrentOwnerAccess } from '@/features/owner/server';
import { createStripeClient } from '@/features/billing/server/stripeClient';

export const dynamic = 'force-dynamic';

const requireOwner = async () => {
  const owner = await getCurrentOwnerAccess();
  return owner.isOwner
    ? null
    : createApiErrorResponse(403, 'owner_access_required', 'Owner access is required.');
};

const createBillingSettingsErrorResponse = (error: unknown) => {
  if (error instanceof SyntaxError) {
    return createApiErrorResponse(400, 'invalid_json', 'Request body must be valid JSON.');
  }
  if (error instanceof OwnerBillingSettingsStoreError) {
    return createApiErrorResponse(
      error.status,
      error.status === 503 ? 'billing_not_configured' : 'owner_request_invalid',
      error.message,
    );
  }
  console.error('Failed to update owner billing history settings:', error);
  return createApiErrorResponse(500, 'owner_billing_unavailable', 'Unable to update billing history settings.');
};

export async function GET() {
  const ownerError = await requireOwner();
  if (ownerError) return ownerError;

  const config = await getBillingConfigStatusWithCatalog();

  try {
    const historySettings = await getOwnerBillingHistorySettings();
    const [ledgerMetrics, attentionEvents] = await Promise.all([
      getBillingLedgerMetrics({ effectiveStart: historySettings.effectiveStart }),
      listBillingAttentionEvents({ effectiveStart: historySettings.effectiveStart }),
    ]);
    if (!process.env.STRIPE_SECRET_KEY) {
      return createNoStoreJsonResponse(buildOwnerBillingSnapshot({
        config,
        checkoutSessions: [],
        subscriptions: [],
        historySettings,
        ledgerMetrics,
        attentionEvents,
      }));
    }

    const stripe = createStripeClient();
    const createdGte = Math.floor(Date.parse(historySettings.effectiveStart) / 1000);
    const [checkoutSessions, subscriptions, refunds] = await Promise.all([
      listStripeCheckoutHistory({
        stripe,
        createdGte,
        limit: historySettings.limit,
      }),
      listStripeSubscriptions({ stripe }),
      listStripeRefunds({ stripe, createdGte }),
    ]);
    const mappedClerkUserIds = subscriptions
      .map((subscription) => subscription.metadata?.clerkUserId)
      .filter((userId): userId is string => Boolean(userId));
    const existingClerkUserIds = mappedClerkUserIds.length > 0
      ? await findExistingClerkUserIds({
          clerk: await clerkClient(),
          userIds: mappedClerkUserIds,
        })
      : new Set<string>();

    return createNoStoreJsonResponse(buildOwnerBillingSnapshot({
      config,
      checkoutSessions,
      subscriptions,
      refunds,
      historySettings,
      existingClerkUserIds,
      ledgerMetrics,
      attentionEvents,
    }));
  } catch (error) {
    console.error('Failed to load owner billing summary:', error);
    return createApiErrorResponse(500, 'owner_billing_unavailable', 'Unable to load billing summary.');
  }
}

export async function PUT(request: Request) {
  const ownerError = await requireOwner();
  if (ownerError) return ownerError;

  try {
    const body = await request.json() as { historyLimit?: unknown };
    await updateOwnerBillingHistoryLimit({ value: body.historyLimit });
    return createNoStoreJsonResponse({
      historySettings: await getOwnerBillingHistorySettings(),
    });
  } catch (error) {
    return createBillingSettingsErrorResponse(error);
  }
}

export async function DELETE() {
  const ownerError = await requireOwner();
  if (ownerError) return ownerError;

  try {
    await clearOwnerBillingHistory();
    return createNoStoreJsonResponse({
      historySettings: await getOwnerBillingHistorySettings(),
    });
  } catch (error) {
    return createBillingSettingsErrorResponse(error);
  }
}
