import { currentUser } from '@clerk/nextjs/server';
import type Stripe from 'stripe';

import { isClerkAuthConfigured } from '@/features/account/server';
import { discoverAccountBilling } from '@/features/billing/server';
import { createStripeClient } from '@/features/billing/server/stripeClient';
import { BillingEntitlementBusyError, syncSubscriptionAccess } from '@/features/billing/server/syncSubscriptionAccess';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';

export const dynamic = 'force-dynamic';

// Statuses that can still grant a plan (past_due only inside its payment grace,
// which the projection itself decides).
const PLAN_STATUSES = new Set(['active', 'trialing', 'past_due']);

/**
 * Right after Checkout returns, the account may not show its plan yet: the
 * webhook can be in flight or waiting on the account lock. This asks Stripe for
 * the account's current plan and projects it through the same locked path the
 * webhook uses, so the page can confirm the plan instead of showing Free.
 *
 * - `confirmed`: Stripe has a plan subscription and the account now reflects it.
 * - `none`: Stripe has no open plan subscription for this account.
 * - `pending`: another update holds the account; ask again after retryAfterSeconds.
 * Unreadable billing is an error, never `none`.
 */
const projectPlan = async (subscriptionId: string, stripe: Stripe, checkoutSessionId?: string) => {
  try {
    const outcome = await syncSubscriptionAccess(subscriptionId, stripe, checkoutSessionId);
    return createNoStoreJsonResponse({ state: outcome === 'account_missing' ? 'none' : 'confirmed' });
  } catch (error) {
    if (error instanceof BillingEntitlementBusyError) {
      return createNoStoreJsonResponse({ state: 'pending', retryAfterSeconds: 3 });
    }
    throw error;
  }
};

const readCheckoutSessionId = async (request: Request): Promise<string | null> => {
  try {
    const body = await request.json() as { checkoutSessionId?: unknown };
    return typeof body.checkoutSessionId === 'string' && /^cs_[A-Za-z0-9_]{1,200}$/.test(body.checkoutSessionId)
      ? body.checkoutSessionId
      : null;
  } catch {
    return null;
  }
};

export async function POST(request: Request) {
  try {
    if (!isClerkAuthConfigured()) {
      return createApiErrorResponse(503, 'account_auth_unconfigured', 'Account sign-in is temporarily unavailable.');
    }
    const user = await currentUser();
    if (!user) return createApiErrorResponse(401, 'sign_in_required', 'Sign in to confirm your plan.');
    if (!process.env.STRIPE_SECRET_KEY) {
      return createApiErrorResponse(503, 'billing_not_configured', 'Billing is temporarily unavailable.');
    }

    const stripe = createStripeClient();
    const checkoutSessionId = await readCheckoutSessionId(request);
    if (checkoutSessionId) {
      // The session Checkout returned from. Before the first webhook the
      // account has no stored customer yet, so this is the only way to find it.
      // It counts only when it was started by this account.
      const session = await stripe.checkout.sessions.retrieve(checkoutSessionId);
      const sessionUserId = session.client_reference_id ?? session.metadata?.clerkUserId ?? null;
      const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id ?? null;
      if (sessionUserId === user.id && session.metadata?.billingPurpose === 'product_access') {
        if (session.status !== 'complete' || !subscriptionId) return createNoStoreJsonResponse({ state: 'pending', retryAfterSeconds: 5 });
        return projectPlan(subscriptionId, stripe, session.id);
      }
    }
    const billing = await discoverAccountBilling({ clerkUserId: user.id, privateMetadata: user.privateMetadata, stripe });
    if (billing.state === 'unknown') {
      return createApiErrorResponse(503, 'account_entitlement_unavailable', 'CardForge could not read your billing yet.', {
        retryAfterSeconds: 5,
        nextAction: 'This page keeps checking. You have not been charged twice.',
      });
    }
    const plan = billing.openSubscriptions.find((subscription) => (
      subscription.purpose === 'product_access' && PLAN_STATUSES.has(subscription.status)
    ));
    if (!plan) return createNoStoreJsonResponse({ state: 'none' });
    return projectPlan(plan.id, stripe);
  } catch (error) {
    console.error('Failed to confirm account plan:', error);
    return createApiErrorResponse(503, 'account_entitlement_unavailable', 'CardForge could not confirm your plan yet.', {
      retryAfterSeconds: 5,
      nextAction: 'This page keeps checking. You have not been charged twice.',
    });
  }
}
