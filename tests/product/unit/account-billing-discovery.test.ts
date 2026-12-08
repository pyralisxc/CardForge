import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';

const db = vi.hoisted(() => ({ rows: [] as { stripe_customer_id: string | null }[], error: null as unknown, configured: true }));
vi.mock('@/infrastructure/database/supabaseServer', () => ({
  getSupabaseServerClient: () => (db.configured ? {
    from: () => ({ select: () => ({ eq: () => ({ order: () => ({ range: async () => ({ data: db.error ? null : db.rows, error: db.error }) }) }) }) }),
  } : null),
}));

import { discoverAccountBilling, stripeDashboardSubscriptionUrl } from '@/features/billing/server/accountBillingDiscovery';

const subscription = (id: string, customer: string, status: string, extra: Record<string, unknown> = {}) =>
  ({ id, customer, status, livemode: true, cancel_at_period_end: false, cancel_at: null, ...extra }) as unknown as Stripe.Subscription;
const stripeWith = (byCustomer: Record<string, Stripe.Subscription[] | Error>) => ({
  subscriptions: {
    list: vi.fn(async ({ customer }: { customer: string }) => {
      const result = byCustomer[customer];
      if (result instanceof Error) throw result;
      return { data: result ?? [], has_more: false };
    }),
  },
}) as unknown as Stripe;

beforeEach(() => { db.rows = []; db.error = null; db.configured = true; delete process.env.STRIPE_SECRET_KEY; });

describe('account billing discovery', () => {
  it('is clear without calling Stripe when no customer is mapped', async () => {
    const stripe = stripeWith({});
    expect(await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: {}, stripe })).toMatchObject({ state: 'clear', endingSubscriptions: [], openSubscriptions: [] });
    expect(stripe.subscriptions.list).not.toHaveBeenCalled();
  });

  it('finds a live subscription on an older ledger customer, not only the stored one', async () => {
    db.rows = [{ stripe_customer_id: 'cus_old' }, { stripe_customer_id: 'cus_stored' }, { stripe_customer_id: null }];
    const stripe = stripeWith({ cus_stored: [subscription('sub_new', 'cus_stored', 'canceled')], cus_old: [subscription('sub_old', 'cus_old', 'active')] });
    const result = await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: { cardforgeStripeCustomerId: 'cus_stored' }, stripe });
    expect(result).toMatchObject({ state: 'live', blocking: [{ id: 'sub_old', customerId: 'cus_old', status: 'active' }] });
  });

  it.each(['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete'])('treats %s as unresolved billing', async (status) => {
    const stripe = stripeWith({ cus_a: [subscription('sub_a', 'cus_a', status)] });
    expect((await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: { cardforgeStripeCustomerId: 'cus_a' }, stripe })).state).toBe('live');
  });

  it.each(['canceled', 'incomplete_expired'])('treats %s as closed', async (status) => {
    const stripe = stripeWith({ cus_a: [subscription('sub_a', 'cus_a', status)] });
    expect(await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: { cardforgeStripeCustomerId: 'cus_a' }, stripe })).toMatchObject({ state: 'clear', endingSubscriptions: [], openSubscriptions: [] });
  });

  it('does not block an active subscription Stripe has already set to end, but reports it', async () => {
    const stripe = stripeWith({ cus_a: [subscription('sub_a', 'cus_a', 'active', { cancel_at_period_end: true })] });
    const result = await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: { cardforgeStripeCustomerId: 'cus_a' }, stripe });
    expect(result).toMatchObject({ state: 'clear', endingSubscriptions: [{ id: 'sub_a', endsAtPeriodEnd: true }] });
  });

  it('still blocks a past-due subscription even when it is set to end', async () => {
    const stripe = stripeWith({ cus_a: [subscription('sub_a', 'cus_a', 'past_due', { cancel_at_period_end: true })] });
    expect((await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: { cardforgeStripeCustomerId: 'cus_a' }, stripe })).state).toBe('live');
  });

  it('is unknown, never clear, when any customer cannot be read', async () => {
    db.rows = [{ stripe_customer_id: 'cus_b' }];
    const stripe = stripeWith({ cus_a: [], cus_b: new Error('stripe 500') });
    expect(await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: { cardforgeStripeCustomerId: 'cus_a' }, stripe })).toEqual({ state: 'unknown', reason: 'provider_unavailable' });
  });

  it('is unknown when the customer mapping cannot be read, or Stripe is unconfigured for a mapped account', async () => {
    db.error = { message: 'outage' };
    expect(await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: {}, stripe: stripeWith({}) })).toEqual({ state: 'unknown', reason: 'mapping_unreadable' });
    db.error = null; db.configured = false;
    expect(await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: {}, stripe: stripeWith({}) })).toEqual({ state: 'unknown', reason: 'mapping_unreadable' });
    db.configured = true;
    expect(await discoverAccountBilling({ clerkUserId: 'u', privateMetadata: { cardforgeStripeCustomerId: 'cus_a' } })).toEqual({ state: 'unknown', reason: 'billing_unconfigured' });
  });

  it('links to the matching Stripe Dashboard mode', () => {
    expect(stripeDashboardSubscriptionUrl({ id: 'sub_1', livemode: true })).toBe('https://dashboard.stripe.com/subscriptions/sub_1');
    expect(stripeDashboardSubscriptionUrl({ id: 'sub_1', livemode: false })).toBe('https://dashboard.stripe.com/test/subscriptions/sub_1');
  });
});
