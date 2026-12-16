import { auth, currentUser } from '@clerk/nextjs/server';

import { getCardforgeEntitlementForUserId, isClerkAuthConfigured } from '@/features/account/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import {
  buildBillingPortalSessionParams,
  collectAccountStripeCustomerIds,
  discoverAccountBilling,
  getStripeCustomerIdFromMetadata,
} from '@/features/billing/server';
import { getPublicAppUrl } from '@/infrastructure/http/publicUrl';
import { createStripeClient } from '@/features/billing/server/stripeClient';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    if (!isClerkAuthConfigured()) {
      return createApiErrorResponse(
        503,
        'account_auth_unconfigured',
        'Account sign-in is temporarily unavailable.',
        { nextAction: 'Try again later or contact CardForge support.' },
      );
    }

    const authState = await auth();
    if (!authState.userId) {
      return createApiErrorResponse(401, 'sign_in_required', 'Sign in before managing billing.');
    }

    const user = await currentUser();
    if (!user) {
      return createApiErrorResponse(401, 'sign_in_required', 'Sign in before managing billing.');
    }

    // Stripe's page offers Renew on a plan set to end. While a role already
    // gives Designer, renewing would charge for what the account has, so the
    // page stays closed until that paid plan has run out.
    const roleEntitlement = await getCardforgeEntitlementForUserId(user.id);
    if (roleEntitlement.planSources.role === 'designer' && roleEntitlement.planSources.stripe !== 'free') {
      return createApiErrorResponse(409, 'billing_plan_included_by_role',
        roleEntitlement.role === 'owner' ? 'Your Owner role includes Designer Pass.' : 'Your contributor role includes Designer Pass.',
        { nextAction: 'No paid plan is needed while you hold this role. Contact CardForge support for an invoice or a card change.' });
    }

    if (!process.env.STRIPE_SECRET_KEY) {
      return createApiErrorResponse(
        503,
        'billing_not_configured',
        'Billing management is temporarily unavailable.',
        { nextAction: 'Try again later or contact CardForge support from this account.' },
      );
    }

    const customerId = getStripeCustomerIdFromMetadata(user.privateMetadata ?? {});
    if (!customerId) {
      return createApiErrorResponse(
        403,
        'billing_portal_failed',
        'This account does not have a billing record to manage yet.',
        { nextAction: 'Use the account that started the subscription, or contact CardForge support.' },
      );
    }

    const stripe = createStripeClient();
    const rawBody = await request.text();
    let returnTo: string | undefined;
    let requestedCustomerId: string | undefined;
    if (rawBody.trim()) {
      try {
        const body = JSON.parse(rawBody) as { returnTo?: unknown; customerId?: unknown };
        returnTo = typeof body.returnTo === 'string' && body.returnTo.length <= 2048 ? body.returnTo : undefined;
        requestedCustomerId = typeof body.customerId === 'string' && body.customerId.trim() ? body.customerId.trim() : undefined;
      } catch {
        return createApiErrorResponse(400, 'billing_portal_failed', 'Choose a valid billing return destination.');
      }
    }
    // A customer the account holds besides the entitlement winner, for example
    // from an earlier checkout. Only a customer CardForge itself mapped to this
    // account is accepted; a client-supplied id is never trusted on its own.
    let portalCustomerId = customerId;
    if (requestedCustomerId && requestedCustomerId !== customerId) {
      let trusted: Set<string>;
      try {
        trusted = await collectAccountStripeCustomerIds(user.id, [customerId]);
      } catch {
        return createApiErrorResponse(503, 'billing_portal_failed', 'Billing management is temporarily unavailable.', {
          nextAction: 'Try again in a moment.',
        });
      }
      if (!trusted.has(requestedCustomerId)) {
        return createApiErrorResponse(403, 'billing_portal_failed', 'That billing record is not connected to this account.');
      }
      portalCustomerId = requestedCustomerId;
    }
    const session = await stripe.billingPortal.sessions.create(buildBillingPortalSessionParams({
      appUrl: getPublicAppUrl(),
      customerId: portalCustomerId,
      returnTo,
    }));

    if (!session.url) {
      return createApiErrorResponse(
        502,
        'stripe_portal_url_missing',
        'Stripe did not return a billing portal URL.'
      );
    }

    return createNoStoreJsonResponse({ url: session.url });
  } catch (error) {
    console.error('Failed to create Stripe billing portal session:', error);
    return createApiErrorResponse(
      500,
      'billing_portal_failed',
      'Unable to open billing management.'
    );
  }
}

const OFFERING_LABELS: Record<string, string> = { creator_pass: 'Creator Pass', designer_pass: 'Designer Pass' };

/**
 * Other billable relationships on this account that the primary Manage action
 * does not open. Absent or unreadable billing yields no extras; the primary
 * action is unaffected.
 */
export async function GET() {
  try {
    if (!isClerkAuthConfigured()) return createNoStoreJsonResponse({ options: [], complete: false });
    const user = await currentUser();
    if (!user || !process.env.STRIPE_SECRET_KEY) return createNoStoreJsonResponse({ options: [], complete: false });
    const primary = getStripeCustomerIdFromMetadata(user.privateMetadata ?? {});
    const billing = await discoverAccountBilling({ clerkUserId: user.id, privateMetadata: user.privateMetadata });
    if (billing.state === 'unknown') return createNoStoreJsonResponse({ options: [], complete: false });
    const options = billing.openSubscriptions
      .filter((subscription) => subscription.customerId !== primary)
      .map((subscription) => ({
        customerId: subscription.customerId,
        label: OFFERING_LABELS[subscription.offering ?? ''] ?? 'Other subscription',
        status: subscription.status,
      }));
    return createNoStoreJsonResponse({ options, complete: true });
  } catch (error) {
    console.error('Failed to list billing management options:', error);
    return createNoStoreJsonResponse({ options: [], complete: false });
  }
}
