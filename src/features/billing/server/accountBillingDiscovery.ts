import Stripe from 'stripe';

import { getProductAccessPriceConfiguration } from './planCatalogServer';
import { getStripeCustomerIdFromMetadata } from '../lib/billing';
import { classifySubscriptionBillingPurpose, type BillingOffering, type ClassifiedBillingPurpose } from '../lib/billingPurpose';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { createStripeClient } from '@/features/billing/server/stripeClient';

const addCustomerId = (ids: Set<string>, value: unknown) => {
  if (typeof value === 'string' && value.trim()) ids.add(value.trim());
};

/**
 * Every Stripe customer CardForge has trusted for this account: the seeds the
 * caller already holds (the Clerk-stored customer, the event's customer) plus
 * the webhook ledger's mapping. Checkout can create more than one customer for
 * one account, so a single stored id is never the whole relationship.
 * Throws when the ledger cannot be read; an unreadable mapping is not "none".
 */
export const collectAccountStripeCustomerIds = async (
  clerkUserId: string,
  seeds: readonly unknown[] = [],
): Promise<Set<string>> => {
  const customerIds = new Set<string>();
  for (const seed of seeds) addCustomerId(customerIds, seed);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new Error('Billing storage is not configured.');
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.from('cardforge_billing_subscriptions')
      .select('stripe_customer_id').eq('clerk_user_id', clerkUserId)
      .order('stripe_subscription_id').range(offset, offset + 999);
    if (error) throw error;
    for (const row of data ?? []) addCustomerId(customerIds, row.stripe_customer_id);
    if ((data?.length ?? 0) < 1000) break;
  }
  return customerIds;
};

/** All subscriptions, in any status, on the given customers. Throws if pagination cannot complete. */
export const listCustomerSubscriptions = async (
  stripe: Stripe,
  customerIds: Iterable<string>,
): Promise<Stripe.Subscription[]> => {
  const subscriptions: Stripe.Subscription[] = [];
  for (const customer of customerIds) {
    let startingAfter: string | undefined;
    for (;;) {
      const page = await stripe.subscriptions.list({ customer, status: 'all', limit: 100, starting_after: startingAfter });
      subscriptions.push(...page.data);
      if (!page.has_more) break;
      const last = page.data.at(-1)?.id;
      if (!last || last === startingAfter) throw new Error('Stripe subscription pagination did not complete.');
      startingAfter = last;
    }
  }
  return subscriptions;
};

export interface AccountBillingSubscription {
  id: string;
  customerId: string;
  status: string;
  /** True when Stripe will not renew it: no further charge, but the paid period still runs. */
  endsAtPeriodEnd: boolean;
  livemode: boolean;
  purpose: ClassifiedBillingPurpose;
  offering: BillingOffering | null;
}

interface AccountBillingFacts {
  /** Every trusted Stripe customer for the account. */
  customerIds: string[];
  /** Every subscription not yet closed, whether or not it is set to end. */
  openSubscriptions: AccountBillingSubscription[];
}

export type AccountBillingDiscovery =
  | ({ state: 'clear'; endingSubscriptions: AccountBillingSubscription[] } & AccountBillingFacts)
  | ({ state: 'live'; blocking: AccountBillingSubscription[]; endingSubscriptions: AccountBillingSubscription[] } & AccountBillingFacts)
  /** Provider or mapping outage. Never evidence that the account owes or pays nothing. */
  | { state: 'unknown'; reason: 'billing_unconfigured' | 'mapping_unreadable' | 'provider_unavailable' };

// Closed states cannot bill again. Every other status (active, trialing,
// past_due, unpaid, paused, incomplete) is an open relationship the provider
// still owns, so it is treated as unresolved rather than guessed harmless.
const CLOSED_STATUSES = new Set(['canceled', 'incomplete_expired']);

const isEndingAtPeriodEnd = (subscription: Stripe.Subscription): boolean =>
  (subscription.status === 'active' || subscription.status === 'trialing')
  && (subscription.cancel_at_period_end === true || subscription.cancel_at != null);

/**
 * Current Stripe state for every customer trusted for this account. Used before
 * irreversible account removal; it reads only, and never cancels or refunds.
 */
export const discoverAccountBilling = async ({
  clerkUserId,
  privateMetadata,
  stripe,
}: {
  clerkUserId: string;
  privateMetadata?: Record<string, unknown> | null;
  stripe?: Stripe;
}): Promise<AccountBillingDiscovery> => {
  let customerIds: Set<string>;
  try {
    customerIds = await collectAccountStripeCustomerIds(clerkUserId, [getStripeCustomerIdFromMetadata(privateMetadata ?? {})]);
  } catch (error) {
    console.error('Account billing mapping could not be read:', error);
    return { state: 'unknown', reason: 'mapping_unreadable' };
  }
  // No trusted Stripe customer is a verified absence of billing mappings.
  if (customerIds.size === 0) return { state: 'clear', endingSubscriptions: [], customerIds: [], openSubscriptions: [] };

  let client = stripe;
  if (!client) {
    if (!process.env.STRIPE_SECRET_KEY) return { state: 'unknown', reason: 'billing_unconfigured' };
    client = createStripeClient();
  }

  let subscriptions: Stripe.Subscription[];
  try {
    subscriptions = await listCustomerSubscriptions(client, customerIds);
  } catch (error) {
    console.error('Account billing could not be read from Stripe:', error);
    return { state: 'unknown', reason: 'provider_unavailable' };
  }

  let prices: Awaited<ReturnType<typeof getProductAccessPriceConfiguration>>;
  try {
    prices = await getProductAccessPriceConfiguration();
  } catch (error) {
    console.error('Plan prices could not be read to classify account billing:', error);
    return { state: 'unknown', reason: 'mapping_unreadable' };
  }
  const toSummary = (subscription: Stripe.Subscription): AccountBillingSubscription => {
    const { purpose, offering } = classifySubscriptionBillingPurpose({ subscription, prices });
    return {
      id: subscription.id,
      customerId: typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id,
      status: subscription.status,
      endsAtPeriodEnd: isEndingAtPeriodEnd(subscription),
      livemode: subscription.livemode,
      purpose,
      offering,
    };
  };
  const open = subscriptions.filter((subscription) => !CLOSED_STATUSES.has(subscription.status)).map(toSummary);
  const blocking = open.filter((subscription) => !subscription.endsAtPeriodEnd);
  const endingSubscriptions = open.filter((subscription) => subscription.endsAtPeriodEnd);
  const facts = { customerIds: [...customerIds], openSubscriptions: open };
  return blocking.length > 0
    ? { state: 'live', blocking, endingSubscriptions, ...facts }
    : { state: 'clear', endingSubscriptions, ...facts };
};

export const stripeDashboardSubscriptionUrl = (subscription: Pick<AccountBillingSubscription, 'id' | 'livemode'>): string =>
  `https://dashboard.stripe.com/${subscription.livemode ? '' : 'test/'}subscriptions/${encodeURIComponent(subscription.id)}`;
