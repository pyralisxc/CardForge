import { clerkClient } from '@clerk/nextjs/server';
import type Stripe from 'stripe';

import {
  buildStripePaidAccessMetadata,
  buildStripeRevokedAccessMetadata,
  getPaidPlanForProductAccessOffering,
  shouldRevokeStripePaidAccessForSubscription,
} from '../lib/billing';
import { acquireBillingEntitlementLock, releaseBillingEntitlementLock } from '../lib/billingEventStore';
import {
  classifySubscriptionBillingPurpose,
  listPaidProductSubscriptionIds,
  resolveCurrentProductEntitlement,
} from '../lib/billingPurpose';
import { getProductAccessPriceConfiguration } from './planCatalogServer';
import { collectAccountStripeCustomerIds, listCustomerSubscriptions } from './accountBillingDiscovery';

const objectId = (value: string | { id: string } | null) => typeof value === 'string' ? value : value?.id;

/**
 * `account_missing`: the subscription names a CardForge account that no longer
 * exists (deleted before the event arrived). Nothing is written for it.
 */
export type SubscriptionAccessOutcome = 'paid' | 'free' | 'unchanged' | 'account_missing';

export interface SubscriptionAccessSync {
  outcome: SubscriptionAccessOutcome;
  clerkUserId: string | null;
  /** Every plan subscription of the account that grants access now; more than one is a duplicate to surface. */
  paidProductSubscriptionIds: string[];
}

/** The account lock is held by another projection; retrying shortly will succeed. */
export class BillingEntitlementBusyError extends Error {
  constructor() {
    super('Another product entitlement update is still processing.');
  }
}

/** Short waits for a busy account lock. Another projection normally finishes within a second or two. */
const DEFAULT_LOCK_RETRY_DELAYS_MS = [300, 900, 1800] as const;

const isAccountNotFound = (error: unknown): boolean => (
  Boolean(error) && typeof error === 'object' && (error as { status?: unknown }).status === 404
);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const acquireWithRetry = async (clerkUserId: string, delays: readonly number[]): Promise<string> => {
  for (let attempt = 0; ; attempt += 1) {
    const token = await acquireBillingEntitlementLock({ clerkUserId });
    if (token) return token;
    if (attempt >= delays.length) throw new BillingEntitlementBusyError();
    await wait(delays[attempt]);
  }
};

// Both webhook delivery and owner repair project current Stripe state through
// this one account lock. The ledger supplies identities, never entitlement state.
export const syncSubscriptionAccessDetailed = async (
  subscriptionId: string,
  stripe: Stripe,
  checkoutSessionId?: string,
  { lockRetryDelaysMs = DEFAULT_LOCK_RETRY_DELAYS_MS, now }: { lockRetryDelaysMs?: readonly number[]; now?: Date } = {},
): Promise<SubscriptionAccessSync> => {
  const priceConfiguration = await getProductAccessPriceConfiguration();
  const initial = await stripe.subscriptions.retrieve(subscriptionId);
  const userId = initial.metadata?.clerkUserId;
  if (!userId || classifySubscriptionBillingPurpose({ subscription: initial, prices: priceConfiguration }).purpose !== 'product_access') {
    return { outcome: 'unchanged', clerkUserId: userId ?? null, paidProductSubscriptionIds: [] };
  }
  const token = await acquireWithRetry(userId, lockRetryDelaysMs);
  const acquiredAt = Date.now();
  try {
    const current = await stripe.subscriptions.retrieve(subscriptionId);
    if (current.metadata?.clerkUserId !== userId) throw new Error('The product entitlement owner changed while processing.');
    const clerk = await clerkClient();
    let user: Awaited<ReturnType<typeof clerk.users.getUser>>;
    try {
      user = await clerk.users.getUser(userId);
    } catch (error) {
      // A deleted account has no access to project. Record it; never recreate it.
      if (isAccountNotFound(error)) return { outcome: 'account_missing', clerkUserId: userId, paidProductSubscriptionIds: [] };
      throw error;
    }
    const existingMetadata = user.privateMetadata ?? {};
    // Checkout can create more than one Stripe customer for the same account.
    // Read the existing mapping in full so an older customer's live plan counts.
    const customerIds = await collectAccountStripeCustomerIds(userId, [
      objectId(current.customer),
      existingMetadata.cardforgeStripeCustomerId,
    ]);
    const subscriptions = await listCustomerSubscriptions(stripe, customerIds);
    const resolveAt = now ?? new Date();
    const paidProductSubscriptionIds = listPaidProductSubscriptionIds({
      clerkUserId: userId,
      subscriptions: [...subscriptions.filter((candidate) => candidate.id !== current.id), current],
      prices: priceConfiguration,
      now: resolveAt,
    });
    const result = (outcome: SubscriptionAccessOutcome): SubscriptionAccessSync => ({ outcome, clerkUserId: userId, paidProductSubscriptionIds });
    const resolution = resolveCurrentProductEntitlement({ current, customerSubscriptions: subscriptions, prices: priceConfiguration, now: resolveAt });
    let next: Record<string, unknown>;
    if (resolution.action === 'paid') {
      const subscription = resolution.subscription as Stripe.Subscription;
      const classification = classifySubscriptionBillingPurpose({ subscription, prices: priceConfiguration });
      if (classification.offering !== 'creator_pass' && classification.offering !== 'designer_pass') {
        throw new Error('The active product subscription no longer matches a configured CardForge plan.');
      }
      next = buildStripePaidAccessMetadata({ existingMetadata,
        paidPlan: getPaidPlanForProductAccessOffering(classification.offering),
        stripeCustomerId: objectId(subscription.customer), stripeSubscriptionId: subscription.id,
        stripeCheckoutSessionId: checkoutSessionId,
        stripeGraceEndsAt: resolution.graceEndsAt,
        stripeEndsAtPeriodEnd: subscription.cancel_at_period_end === true || subscription.cancel_at != null,
        stripePaidThroughAt: readSubscriptionPaidThrough(subscription),
      });
    } else if (resolution.action === 'free' && shouldRevokeStripePaidAccessForSubscription(existingMetadata, resolution.subscription.id)) {
      next = buildStripeRevokedAccessMetadata(existingMetadata);
    } else return result('unchanged');
    // A field the older projection never wrote reads as null, not as a change.
    const changed = Object.keys(next).some((key) => key !== 'cardforgeStripeAccessUpdatedAt'
      && JSON.stringify(next[key] ?? null) !== JSON.stringify(existingMetadata[key] ?? null));
    if (!changed) return result('unchanged');
    // Do not revive an expired lease using a stale provider/account snapshot.
    if (Date.now() - acquiredAt >= 30_000) throw new Error('The entitlement read took too long. Retry with current state.');
    await clerk.users.updateUserMetadata(userId, { privateMetadata: next });
    return result(resolution.action === 'paid' ? 'paid' : 'free');
  } finally {
    await releaseBillingEntitlementLock({ clerkUserId: userId, leaseToken: token });
  }
};

export const syncSubscriptionAccess = async (
  subscriptionId: string,
  stripe: Stripe,
  checkoutSessionId?: string,
  options?: { lockRetryDelaysMs?: readonly number[]; now?: Date },
): Promise<SubscriptionAccessOutcome> => (
  (await syncSubscriptionAccessDetailed(subscriptionId, stripe, checkoutSessionId, options)).outcome
);

/**
 * When a subscription will not renew, the instant its paid time ends: Stripe's
 * own cancel time, or the end of the current period (read from the items in
 * current API versions).
 */
const readSubscriptionPaidThrough = (subscription: Stripe.Subscription): string | null => {
  const seconds = subscription.cancel_at
    ?? (subscription as { current_period_end?: number | null }).current_period_end
    ?? subscription.items?.data?.[0]?.current_period_end
    ?? null;
  return typeof seconds === 'number' && Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;
};
