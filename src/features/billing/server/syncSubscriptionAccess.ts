import { clerkClient } from '@clerk/nextjs/server';
import type Stripe from 'stripe';

import {
  buildStripePaidAccessMetadata,
  buildStripeRevokedAccessMetadata,
  getPaidPlanForProductAccessOffering,
  shouldRevokeStripePaidAccessForSubscription,
} from '../lib/billing';
import { acquireBillingEntitlementLock, releaseBillingEntitlementLock } from '../lib/billingEventStore';
import { classifySubscriptionBillingPurpose, resolveCurrentProductEntitlement } from '../lib/billingPurpose';
import { getProductAccessPriceConfiguration } from './planCatalogServer';
import { collectAccountStripeCustomerIds, listCustomerSubscriptions } from './accountBillingDiscovery';

const objectId = (value: string | { id: string } | null) => typeof value === 'string' ? value : value?.id;

// Both webhook delivery and owner repair project current Stripe state through
// this one account lock. The ledger supplies identities, never entitlement state.
export const syncSubscriptionAccess = async (
  subscriptionId: string,
  stripe: Stripe,
  checkoutSessionId?: string,
): Promise<'paid' | 'free' | 'unchanged'> => {
  const priceConfiguration = await getProductAccessPriceConfiguration();
  const initial = await stripe.subscriptions.retrieve(subscriptionId);
  const userId = initial.metadata?.clerkUserId;
  if (!userId || classifySubscriptionBillingPurpose({ subscription: initial, prices: priceConfiguration }).purpose !== 'product_access') {
    return 'unchanged';
  }
  const token = await acquireBillingEntitlementLock({ clerkUserId: userId });
  if (!token) throw new Error('Another product entitlement update is still processing.');
  const acquiredAt = Date.now();
  try {
    const current = await stripe.subscriptions.retrieve(subscriptionId);
    if (current.metadata?.clerkUserId !== userId) throw new Error('The product entitlement owner changed while processing.');
    const clerk = await clerkClient();
    const user = await clerk.users.getUser(userId);
    const existingMetadata = user.privateMetadata ?? {};
    // Checkout can create more than one Stripe customer for the same account.
    // Read the existing mapping in full so an older customer's live plan counts.
    const customerIds = await collectAccountStripeCustomerIds(userId, [
      objectId(current.customer),
      existingMetadata.cardforgeStripeCustomerId,
    ]);
    const subscriptions = await listCustomerSubscriptions(stripe, customerIds);
    const resolution = resolveCurrentProductEntitlement({ current, customerSubscriptions: subscriptions, prices: priceConfiguration });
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
      });
    } else if (resolution.action === 'free' && shouldRevokeStripePaidAccessForSubscription(existingMetadata, resolution.subscription.id)) {
      next = buildStripeRevokedAccessMetadata(existingMetadata);
    } else return 'unchanged';
    const changed = Object.keys(next).some((key) => key !== 'cardforgeStripeAccessUpdatedAt'
      && JSON.stringify(next[key]) !== JSON.stringify(existingMetadata[key]));
    if (!changed) return 'unchanged';
    // Do not revive an expired lease using a stale provider/account snapshot.
    if (Date.now() - acquiredAt >= 30_000) throw new Error('The entitlement read took too long. Retry with current state.');
    await clerk.users.updateUserMetadata(userId, { privateMetadata: next });
    return resolution.action === 'paid' ? 'paid' : 'free';
  } finally {
    await releaseBillingEntitlementLock({ clerkUserId: userId, leaseToken: token });
  }
};
