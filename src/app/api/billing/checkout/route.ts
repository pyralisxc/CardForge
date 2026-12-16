import { createHash } from 'node:crypto';

import { currentUser } from '@clerk/nextjs/server';
import type Stripe from 'stripe';

import {
  buildProductAccessCheckoutSessionParams,
  discoverAccountBilling,
  getStripeCustomerIdFromMetadata,
  normalizeProductAccessOffering,
} from '@/features/billing/server';
import { primaryEmailAddress } from '@/domain/entitlements';
import { getCardforgeEntitlementForUserId, isClerkAuthConfigured } from '@/features/account/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import { getPublicAppUrl } from '@/infrastructure/http/publicUrl';
import { getBillingConfigStatusWithCatalog, getProductAccessPriceId } from '@/features/billing/server/planCatalogServer';
import { createStripeClient } from '@/features/billing/server/stripeClient';

export const dynamic = 'force-dynamic';

const isOpenPlanCheckout = (session: Stripe.Checkout.Session) => (
  session.status === 'open' && session.metadata?.billingPurpose === 'product_access'
);

/**
 * One open plan Checkout per account. Two tabs (or a Creator and a Designer
 * click) would otherwise each hold a payable session and could both complete,
 * leaving two subscriptions. The newest request wins: every other open plan
 * session for this customer is expired, so its page can no longer be paid.
 * A replayed session that a later request already expired is recreated.
 * Best effort: if Stripe cannot list or expire, the new session still returns
 * and the webhook reports any duplicate plan to the Owner.
 */
const keepOnlyThisPlanCheckoutOpen = async (
  stripe: Stripe,
  customerId: string,
  created: Stripe.Checkout.Session,
  params: Stripe.Checkout.SessionCreateParams,
  replayKey: string,
): Promise<Stripe.Checkout.Session> => {
  try {
    let session = created;
    let open = (await stripe.checkout.sessions.list({ customer: customerId, status: 'open', limit: 20 })).data.filter(isOpenPlanCheckout);
    if (!open.some((candidate) => candidate.id === session.id)) {
      session = await stripe.checkout.sessions.create(params, { idempotencyKey: `${replayKey}-after-${created.id.slice(-12)}` });
      open = open.filter((candidate) => candidate.id !== session.id);
    }
    for (const other of open) {
      if (other.id === session.id) continue;
      try {
        await stripe.checkout.sessions.expire(other.id);
      } catch (error) {
        console.error('An older plan checkout could not be expired:', error);
      }
    }
    return session;
  } catch (error) {
    console.error('Open plan checkouts could not be checked:', error);
    return created;
  }
};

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

    const user = await currentUser();
    if (!user) {
      return createApiErrorResponse(401, 'sign_in_required', 'Sign in before starting checkout.');
    }

    // A role that includes Designer Pass makes a paid plan a double charge.
    const roleEntitlement = await getCardforgeEntitlementForUserId(user.id);
    if (roleEntitlement.planSources.role === 'designer') {
      return createApiErrorResponse(409, 'billing_plan_included_by_role',
        roleEntitlement.role === 'owner' ? 'Your Owner role includes Designer Pass.' : 'Your contributor role includes Designer Pass.',
        { nextAction: 'No paid plan is needed while you hold this role.' });
    }

    const rawBody = await request.text();
    let requestedOffering: unknown = 'creator_pass';
    let requestedReturnTo: unknown;
    if (rawBody.trim()) {
      try {
        const body = JSON.parse(rawBody) as { offering?: unknown; returnTo?: unknown };
        requestedOffering = body.offering ?? 'creator_pass';
        requestedReturnTo = body.returnTo;
      } catch {
        return createApiErrorResponse(400, 'billing_checkout_failed', 'Choose a valid CardForge plan.');
      }
    }
    const offering = normalizeProductAccessOffering(requestedOffering);
    if (!offering) {
      return createApiErrorResponse(400, 'billing_checkout_failed', 'Choose a valid CardForge plan.');
    }

    const config = await getBillingConfigStatusWithCatalog();
    const isConfigured = offering === 'designer_pass'
      ? config.designerPassConfigured
      : config.productAccessConfigured;
    if (!isConfigured) {
      return createApiErrorResponse(
        503,
        'billing_not_configured',
        'Secure checkout is temporarily unavailable.',
        { nextAction: 'Try again later or contact CardForge support if this plan should be available.' },
      );
    }

    const stripe = createStripeClient();

    // Checkout with only an email creates a new Stripe customer every time, so a
    // repeat or concurrent checkout would leave a second, unmanaged subscription.
    // Look at the account's trusted billing first and reuse its customer.
    const billing = await discoverAccountBilling({ clerkUserId: user.id, privateMetadata: user.privateMetadata, stripe });
    if (billing.state === 'unknown') {
      return createApiErrorResponse(
        503,
        'billing_checkout_failed',
        'CardForge could not confirm your current billing, so checkout was not started.',
        { nextAction: 'Try again in a moment. You have not been charged.' },
      );
    }
    if (billing.openSubscriptions.some((subscription) => subscription.purpose === 'product_access' && !subscription.endsAtPeriodEnd)) {
      return createApiErrorResponse(
        409,
        'billing_checkout_failed',
        'This account already has a CardForge plan subscription.',
        { kind: 'conflict', retryable: false, nextAction: 'Open Account, then Plan & billing, and choose Change plan or cancel to switch plans, update your card, or cancel.' },
      );
    }
    const storedCustomerId = getStripeCustomerIdFromMetadata(user.privateMetadata ?? {});
    const primaryEmail = primaryEmailAddress(user);
    let customerId = storedCustomerId ?? (billing.customerIds.length === 1 ? billing.customerIds[0] : null);
    if (!customerId && billing.customerIds.length === 0) {
      // First purchase: every concurrent checkout (two tabs, two plans) must share
      // one Stripe customer, because Checkout with only an email creates a new one
      // per session. The key depends on the account alone and the params are
      // constant, so Stripe returns the same customer for the next 24 hours; the
      // email is attached afterwards so a changed email cannot conflict with it.
      const created = await stripe.customers.create(
        { metadata: { clerkUserId: user.id } },
        { idempotencyKey: `product-customer-${user.id}` },
      );
      customerId = created.id;
      if (primaryEmail) await stripe.customers.update(customerId, { email: primaryEmail });
    }
    const priceId = await getProductAccessPriceId(offering);
    if (!priceId) {
      return createApiErrorResponse(503, 'billing_not_configured', 'Secure checkout is temporarily unavailable.');
    }
    const returnTo = typeof requestedReturnTo === 'string' && requestedReturnTo.length <= 2048
      ? requestedReturnTo
      : undefined;
    // Stripe replays the same session for an identical request inside this
    // window, so a double click or second tab for the same plan cannot make
    // two customers before the first webhook arrives.
    const replayKey = `product-checkout-${user.id}-${createHash('sha256')
      .update(JSON.stringify({ offering, returnTo: returnTo ?? null, customerId }))
      .digest('hex').slice(0, 24)}-${Math.floor(Date.now() / (10 * 60 * 1000))}`;
    const params = buildProductAccessCheckoutSessionParams({
      appUrl: getPublicAppUrl(),
      customerId,
      email: primaryEmail,
      offering,
      priceId,
      returnTo,
      userId: user.id,
    });
    let session: Stripe.Checkout.Session = await stripe.checkout.sessions.create(params, { idempotencyKey: replayKey });
    if (customerId) session = await keepOnlyThisPlanCheckoutOpen(stripe, customerId, session, params, replayKey);

    if (!session.url) {
      return createApiErrorResponse(
        502,
        'stripe_checkout_url_missing',
        'Stripe did not return a checkout URL.'
      );
    }

    return createNoStoreJsonResponse({ url: session.url });
  } catch (error) {
    console.error('Failed to create Stripe checkout session:', error);
    return createApiErrorResponse(
      500,
      'billing_checkout_failed',
      'Unable to start checkout.'
    );
  }
}
