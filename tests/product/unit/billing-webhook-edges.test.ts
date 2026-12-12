import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  begin: vi.fn(),
  finish: vi.fn(),
  sync: vi.fn(),
  prices: vi.fn(),
  stripe: {
    webhooks: { constructEvent: (body: string) => JSON.parse(body) },
    checkout: { sessions: { listLineItems: vi.fn() } },
    invoicePayments: { list: vi.fn() },
    invoices: { retrieve: vi.fn() },
    paymentIntents: { retrieve: vi.fn() },
    subscriptions: { retrieve: vi.fn(), cancel: vi.fn() },
  },
}));

vi.mock('@/features/billing/server', async () => ({
  ...await vi.importActual<object>('@/features/billing/lib/billing'),
  ...await vi.importActual<object>('@/features/billing/lib/billingPurpose'),
  BILLING_ATTENTION_OUTCOMES: (await vi.importActual<typeof import('@/features/billing/lib/billingEventStore')>('@/features/billing/lib/billingEventStore')).BILLING_ATTENTION_OUTCOMES,
  beginBillingEvent: h.begin,
  finishBillingEvent: h.finish,
}));
vi.mock('@/features/billing/server/syncSubscriptionAccess', () => ({ syncSubscriptionAccessDetailed: h.sync }));
vi.mock('@/features/billing/server/planCatalogServer', () => ({ getProductAccessPriceConfiguration: h.prices }));
vi.mock('@/features/billing/server/stripeClient', () => ({ createStripeClient: () => h.stripe }));

import { processStripeWebhook } from '@/features/billing/server/processStripeWebhook';

const productMetadata = { clerkUserId: 'user_1', billingPurpose: 'product_access', billingOffering: 'creator_pass' };
const subscription = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub_1', status: 'active', customer: 'cus_1', latest_invoice: 'in_latest', metadata: productMetadata,
  items: { data: [{ price: { id: 'price_creator', unit_amount: 899, currency: 'usd' } }] },
  ...overrides,
});
const deliver = (event: Record<string, unknown>) => processStripeWebhook(new Request('https://cardforge.example/api/billing/webhook', {
  method: 'POST',
  headers: { 'stripe-signature': 'sig' },
  body: JSON.stringify({ id: 'evt_1', created: 1_800_000_000, ...event }),
}));
const finished = () => h.finish.mock.calls.at(-1)?.[0] as Record<string, unknown>;

beforeEach(() => {
  vi.resetAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  h.prices.mockResolvedValue({ creatorPassPriceId: 'price_creator', designerPassPriceId: 'price_designer' });
  h.begin.mockResolvedValue('accepted');
  h.finish.mockResolvedValue(undefined);
  h.sync.mockResolvedValue({ outcome: 'paid', clerkUserId: 'user_1', paidProductSubscriptionIds: ['sub_1'] });
  h.stripe.subscriptions.retrieve.mockResolvedValue(subscription());
  h.stripe.subscriptions.cancel.mockResolvedValue({});
  h.stripe.invoicePayments.list.mockResolvedValue({ data: [{ invoice: 'in_latest' }] });
  h.stripe.invoices.retrieve.mockResolvedValue({ id: 'in_latest', parent: { subscription_details: { subscription: 'sub_1' } } });
});

describe('paid events are never silently ignored', () => {
  it('fails (so Stripe retries) and records attention when a plan event matches no configured price', async () => {
    const response = await deliver({ type: 'customer.subscription.updated', data: { object: subscription({ items: { data: [{ price: { id: 'price_unlinked', unit_amount: 899, currency: 'usd' } }] } }) } });
    expect(response.status).toBe(500);
    expect(finished()).toMatchObject({ status: 'failed', failureMessage: expect.stringContaining('Needs attention') });
    expect(h.sync).not.toHaveBeenCalled();
  });

  it('fails when the price catalog cannot be read instead of classifying against a partial list', async () => {
    h.prices.mockRejectedValue(new Error('The plan price catalog could not be read.'));
    const response = await deliver({ type: 'customer.subscription.updated', data: { object: subscription() } });
    expect(response.status).toBe(500);
    expect(h.begin).not.toHaveBeenCalled();
  });

  it('still ignores events that are not CardForge payments at all', async () => {
    const response = await deliver({ type: 'customer.subscription.updated', data: { object: subscription({ metadata: {} }) } });
    expect(response.status).toBe(200);
    expect(finished()).toMatchObject({ status: 'ignored' });
  });

  it('records the classification a retry reached so the ledger stops counting it unmatched', async () => {
    await deliver({ type: 'customer.subscription.updated', data: { object: subscription() } });
    expect(finished()).toMatchObject({ status: 'processed', classification: { billingPurpose: 'product_access', billingOffering: 'creator_pass' } });
  });
});

describe('accounts deleted before their event arrives', () => {
  it('acknowledges the event, writes nothing, and records it', async () => {
    h.sync.mockResolvedValue({ outcome: 'account_missing', clerkUserId: 'user_1', paidProductSubscriptionIds: [] });
    const response = await deliver({ type: 'customer.subscription.deleted', data: { object: subscription({ status: 'canceled' }) } });
    expect(response.status).toBe(200);
    expect(finished()).toMatchObject({ status: 'ignored', resultingEntitlement: 'account_missing' });
    const body = await response.json() as Record<string, unknown>;
    expect(JSON.stringify(body)).not.toContain('user_1');
  });
});

describe('duplicate plan subscriptions', () => {
  it('surfaces an account with two plans granting access', async () => {
    h.sync.mockResolvedValue({ outcome: 'paid', clerkUserId: 'user_1', paidProductSubscriptionIds: ['sub_1', 'sub_2'] });
    await deliver({ type: 'customer.subscription.created', data: { object: subscription() } });
    expect(finished()).toMatchObject({ status: 'processed', resultingEntitlement: 'paid_duplicate_plans' });
  });
});

describe('refunds and disputes', () => {
  const refund = (overrides: Record<string, unknown> = {}) => ({
    type: 'charge.refunded',
    data: { object: { id: 'ch_1', payment_intent: 'pi_1', amount: 899, amount_refunded: 899, refunded: true, currency: 'usd', ...overrides } },
  });

  it('ends the subscription and paid access on a full refund of the current period', async () => {
    h.sync.mockResolvedValue({ outcome: 'free', clerkUserId: 'user_1', paidProductSubscriptionIds: [] });
    const response = await deliver(refund());
    expect(response.status).toBe(200);
    expect(h.stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1', expect.objectContaining({ prorate: false, invoice_now: false }), { idempotencyKey: 'cardforge-end-access-evt_1' });
    expect(h.sync).toHaveBeenCalledWith('sub_1', h.stripe);
    expect(finished()).toMatchObject({ status: 'processed', resultingEntitlement: 'refund_access_ended', classification: { subscriptionId: 'sub_1' } });
    // Not part of subscription event ordering, so it can never be marked stale.
    expect(h.begin.mock.calls[0][0]).toMatchObject({ eventType: 'charge.refunded', subscriptionId: null, amountCents: 899 });
  });

  it('records a partial refund or a refund of an earlier period without changing access', async () => {
    await deliver(refund({ amount_refunded: 300, refunded: false }));
    expect(finished()).toMatchObject({ resultingEntitlement: 'refund_partial' });
    h.stripe.invoicePayments.list.mockResolvedValue({ data: [{ invoice: 'in_old' }] });
    h.stripe.invoices.retrieve.mockResolvedValue({ id: 'in_old', parent: { subscription_details: { subscription: 'sub_1' } } });
    await deliver(refund());
    expect(finished()).toMatchObject({ resultingEntitlement: 'refund_earlier_period' });
    expect(h.stripe.subscriptions.cancel).not.toHaveBeenCalled();
    expect(h.sync).not.toHaveBeenCalled();
  });

  it('does not cancel again when the subscription already ended', async () => {
    h.stripe.subscriptions.retrieve.mockResolvedValue(subscription({ status: 'canceled' }));
    await deliver(refund());
    expect(h.stripe.subscriptions.cancel).not.toHaveBeenCalled();
    expect(h.sync).toHaveBeenCalled();
  });

  it('records a one-time support refund without touching plans', async () => {
    h.stripe.invoicePayments.list.mockResolvedValue({ data: [] });
    h.stripe.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_1', metadata: { billingPurpose: 'creator_support', billingOffering: 'support_one_time' } });
    await deliver(refund());
    expect(finished()).toMatchObject({ status: 'processed', resultingEntitlement: 'refund_recorded', classification: { billingPurpose: 'creator_support' } });
    expect(h.stripe.subscriptions.cancel).not.toHaveBeenCalled();
  });

  it('flags an opened dispute for the Owner and keeps access while it is open', async () => {
    await deliver({ type: 'charge.dispute.created', data: { object: { id: 'dp_1', payment_intent: 'pi_1', amount: 899, currency: 'usd', reason: 'fraudulent', status: 'needs_response' } } });
    expect(finished()).toMatchObject({ status: 'processed', resultingEntitlement: 'dispute_open' });
    expect(h.stripe.subscriptions.cancel).not.toHaveBeenCalled();
  });

  it('ends access on a lost dispute and only records a won one', async () => {
    h.sync.mockResolvedValue({ outcome: 'free', clerkUserId: 'user_1', paidProductSubscriptionIds: [] });
    await deliver({ type: 'charge.dispute.closed', data: { object: { id: 'dp_1', payment_intent: 'pi_1', amount: 899, currency: 'usd', reason: 'fraudulent', status: 'lost' } } });
    expect(finished()).toMatchObject({ resultingEntitlement: 'dispute_lost_access_ended' });
    expect(h.stripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
    await deliver({ id: 'evt_2', type: 'charge.dispute.closed', data: { object: { id: 'dp_2', payment_intent: 'pi_1', amount: 899, currency: 'usd', reason: 'fraudulent', status: 'won' } } });
    expect(finished()).toMatchObject({ resultingEntitlement: 'dispute_closed' });
    expect(h.stripe.subscriptions.cancel).toHaveBeenCalledTimes(1);
  });

  it('retries when Stripe cannot be read to find the refunded plan', async () => {
    h.stripe.invoicePayments.list.mockRejectedValue(new Error('Stripe unavailable'));
    const response = await deliver(refund());
    expect(response.status).toBe(500);
  });
});
