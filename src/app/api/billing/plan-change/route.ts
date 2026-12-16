import { createHash } from 'node:crypto';

import { currentUser } from '@clerk/nextjs/server';
import type Stripe from 'stripe';

import {
  discoverAccountBilling,
  normalizeProductAccessOffering,
} from '@/features/billing/server';
import { getBillingConfigStatusWithCatalog, getProductAccessPriceId } from '@/features/billing/server/planCatalogServer';
import { syncSubscriptionAccess } from '@/features/billing/server/syncSubscriptionAccess';
import { getCardforgeEntitlementForUserId, isClerkAuthConfigured } from '@/features/account/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import { createStripeClient } from '@/features/billing/server/stripeClient';

export const dynamic = 'force-dynamic';

const billingFailure = (message: string, nextAction: string) => createApiErrorResponse(
  409,
  'billing_plan_change_failed',
  message,
  { kind: 'conflict', retryable: false, nextAction },
);

/**
 * In-app plan switch on the account's one existing subscription.
 * `confirm: false` previews the cost or credit; `confirm: true` applies it.
 * Stripe owns proration; CardForge only chooses the price and projects access.
 */
export async function POST(request: Request) {
  try {
    if (!isClerkAuthConfigured()) {
      return createApiErrorResponse(503, 'account_auth_unconfigured', 'Account sign-in is temporarily unavailable.', { nextAction: 'Try again later or contact CardForge support.' });
    }
    const user = await currentUser();
    if (!user) return createApiErrorResponse(401, 'sign_in_required', 'Sign in before changing your plan.');

    // A role that includes Designer Pass makes a paid plan a double charge.
    const roleEntitlement = await getCardforgeEntitlementForUserId(user.id);
    if (roleEntitlement.planSources.role === 'designer') {
      return createApiErrorResponse(409, 'billing_plan_included_by_role',
        roleEntitlement.role === 'owner' ? 'Your Owner role includes Designer Pass.' : 'Your contributor role includes Designer Pass.',
        { nextAction: 'No paid plan is needed while you hold this role.' });
    }

    let body: { offering?: unknown; confirm?: unknown; prorationDate?: unknown };
    try {
      body = JSON.parse(await request.text()) as typeof body;
    } catch {
      return createApiErrorResponse(400, 'billing_plan_change_failed', 'Choose a valid CardForge plan.');
    }
    const offering = normalizeProductAccessOffering(body.offering);
    if (!offering) return createApiErrorResponse(400, 'billing_plan_change_failed', 'Choose a valid CardForge plan.');

    const config = await getBillingConfigStatusWithCatalog();
    if (!(offering === 'designer_pass' ? config.designerPassConfigured : config.productAccessConfigured)) {
      return createApiErrorResponse(503, 'billing_not_configured', 'Plan changes are temporarily unavailable.', { nextAction: 'Try again later or contact CardForge support.' });
    }

    const stripe = createStripeClient();
    const billing = await discoverAccountBilling({ clerkUserId: user.id, privateMetadata: user.privateMetadata, stripe });
    if (billing.state === 'unknown') {
      return createApiErrorResponse(503, 'billing_plan_change_failed', 'CardForge could not confirm your current billing, so your plan was not changed.', { nextAction: 'Try again in a moment. You have not been charged.' });
    }
    const product = billing.openSubscriptions.filter((subscription) => subscription.purpose === 'product_access');
    if (product.length !== 1) {
      return billingFailure(
        product.length === 0 ? 'This account has no plan subscription to change.' : 'This account has more than one plan subscription.',
        product.length === 0 ? 'Choose a plan on the Plans page to subscribe.' : 'Open Change plan or cancel in Plan & billing to review them.',
      );
    }
    const summary = product[0];
    if (summary.offering === offering) return billingFailure('You are already on this plan.', 'Nothing to change.');
    if (summary.endsAtPeriodEnd) return billingFailure('Your plan is set to end, so it cannot be switched yet.', 'Open Change plan or cancel in Plan & billing and resume it first.');
    if (summary.status !== 'active' && summary.status !== 'trialing') {
      return billingFailure('Your last payment needs attention before the plan can change.', 'Open Change plan or cancel in Plan & billing and update your card.');
    }

    const subscription = await stripe.subscriptions.retrieve(summary.id);
    const item = subscription.items.data[0];
    if (subscription.items.data.length !== 1 || !item) {
      return billingFailure('This subscription has more than one item, so it cannot be switched here.', 'Open Change plan or cancel in Plan & billing.');
    }
    const upgrade = offering === 'designer_pass';
    // Upgrades are invoiced now; downgrades credit the next invoice.
    const prorationBehavior = upgrade ? 'always_invoice' as const : 'create_prorations' as const;
    const newPriceId = await getProductAccessPriceId(offering);
    if (!newPriceId) {
      return createApiErrorResponse(503, 'billing_not_configured', 'Plan changes are temporarily unavailable.', { nextAction: 'Try again later or contact CardForge support.' });
    }
    const requestedDate = typeof body.prorationDate === 'number' && Number.isFinite(body.prorationDate) ? Math.floor(body.prorationDate) : null;
    const prorationDate = requestedDate && Math.abs(Date.now() / 1000 - requestedDate) < 15 * 60 ? requestedDate : Math.floor(Date.now() / 1000);

    if (body.confirm !== true) {
      const preview = await stripe.invoices.createPreview({
        customer: summary.customerId,
        subscription: summary.id,
        subscription_details: {
          items: [{ id: item.id, price: newPriceId }],
          proration_behavior: prorationBehavior,
          proration_date: prorationDate,
        },
      });
      const prorationNet = preview.lines.data
        .filter((line) => line.period?.start === prorationDate)
        .reduce((total, line) => total + line.amount, 0);
      const newPrice = await stripe.prices.retrieve(newPriceId);
      return createNoStoreJsonResponse({
        offering,
        currency: preview.currency,
        prorationDate,
        dueNow: upgrade ? Math.max(prorationNet, 0) : 0,
        creditOnNextInvoice: upgrade ? 0 : Math.max(-prorationNet, 0),
        renewalAmount: newPrice.unit_amount,
        renewsAt: item.current_period_end ?? null,
      });
    }

    const idempotencyKey = `plan-change-${user.id}-${createHash('sha256').update(`${summary.id}:${offering}:${prorationDate}`).digest('hex').slice(0, 24)}`;
    const updated: Stripe.Subscription = await stripe.subscriptions.update(summary.id, {
      items: [{ id: item.id, price: newPriceId }],
      proration_behavior: prorationBehavior,
      proration_date: prorationDate,
      payment_behavior: 'error_if_incomplete',
      metadata: { billingOffering: offering },
    }, { idempotencyKey });

    // Project the new access now instead of waiting for the webhook; the webhook
    // runs the same projection under the same account lock and stays correct.
    let accessUpdated = true;
    try {
      await syncSubscriptionAccess(updated.id, stripe);
    } catch (error) {
      accessUpdated = false;
      console.error('Plan changed in Stripe but access sync is pending:', error);
    }
    return createNoStoreJsonResponse({ offering, status: updated.status, accessUpdated });
  } catch (error) {
    console.error('Failed to change plan:', error);
    const stripeError = error as { type?: string; message?: string };
    if (stripeError.type === 'StripeCardError') {
      return createApiErrorResponse(402, 'billing_plan_change_failed', 'Your card was declined, so your plan was not changed.', { kind: 'conflict', retryable: false, nextAction: 'Update your card with Change plan or cancel, then try again. You have not been charged.' });
    }
    return createApiErrorResponse(500, 'billing_plan_change_failed', 'CardForge could not change your plan.', { nextAction: 'Try again in a moment. If it keeps failing, contact CardForge support. You have not been charged twice.' });
  }
}
