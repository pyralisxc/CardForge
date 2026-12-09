import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; emailAddresses: { emailAddress: string }[]; primaryEmailAddress?: { emailAddress: string }; privateMetadata: Record<string, unknown> },
  discover: vi.fn(),
  collect: vi.fn(),
  checkoutCreate: vi.fn(),
  portalCreate: vi.fn(),
}));

vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => h.user, auth: async () => ({ userId: h.user?.id ?? null }) }));
vi.mock('@/features/account/server', () => ({ isClerkAuthConfigured: () => true }));
vi.mock('stripe', () => ({
  default: class { checkout = { sessions: { create: h.checkoutCreate } }; billingPortal = { sessions: { create: h.portalCreate } }; },
}));
vi.mock('@/features/billing/server', async () => ({
  ...await vi.importActual<object>('@/features/billing/lib/billing'),
  discoverAccountBilling: h.discover,
  collectAccountStripeCustomerIds: h.collect,
}));

import { POST as checkout } from '@/app/api/billing/checkout/route';
import { GET as portalOptions, POST as portal } from '@/app/api/billing/portal/route';

const sub = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub_1', customerId: 'cus_1', status: 'active', endsAtPeriodEnd: false, livemode: true,
  purpose: 'product_access', offering: 'creator_pass', ...overrides,
});
const facts = (openSubscriptions: ReturnType<typeof sub>[], customerIds: string[]) => ({
  state: 'clear' as const, endingSubscriptions: [], customerIds, openSubscriptions,
});
const post = (handler: (request: Request) => Promise<Response>, body: Record<string, unknown> = {}) =>
  handler(new Request('https://cardforge.example/api', { method: 'POST', body: JSON.stringify(body) }));
const json = async (response: Response) => await response.json() as Record<string, unknown> & { error?: Record<string, unknown> };

beforeEach(() => {
  vi.resetAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  process.env.STRIPE_CREATOR_PASS_PRICE_ID = 'price_creator';
  process.env.STRIPE_DESIGNER_PASS_PRICE_ID = 'price_designer';
  process.env.NEXT_PUBLIC_APP_URL = 'https://cardforge.example';
  h.user = { id: 'user_1', emailAddresses: [{ emailAddress: 'ada@example.test' }], primaryEmailAddress: { emailAddress: 'ada@example.test' }, privateMetadata: {} };
  h.discover.mockResolvedValue(facts([], []));
  h.checkoutCreate.mockResolvedValue({ url: 'https://checkout.stripe.test/s' });
  h.portalCreate.mockResolvedValue({ url: 'https://billing.stripe.test/p' });
});

describe('product checkout for an account with existing billing', () => {
  it('starts a first checkout with email prefill and a replay key, without a customer', async () => {
    const response = await post(checkout, { offering: 'creator_pass' });
    expect(response.status).toBe(200);
    const [params, options] = h.checkoutCreate.mock.calls[0];
    expect(params).toMatchObject({ customer_email: 'ada@example.test' });
    expect(params).not.toHaveProperty('customer');
    expect(options.idempotencyKey).toMatch(/^product-checkout-user_1-[0-9a-f]{24}-\d+$/);
  });

  it('sends the same replay key for a repeated identical request and a different one for another plan', async () => {
    await post(checkout, { offering: 'creator_pass' });
    await post(checkout, { offering: 'creator_pass' });
    await post(checkout, { offering: 'designer_pass' });
    const keys = h.checkoutCreate.mock.calls.map((call) => call[1].idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('refuses a second plan checkout while a product subscription is open, even on another customer', async () => {
    h.discover.mockResolvedValue({ ...facts([sub({ customerId: 'cus_old' })], ['cus_old']), state: 'live', blocking: [sub()] });
    const response = await post(checkout, { offering: 'designer_pass' });
    expect(response.status).toBe(409);
    expect((await json(response)).error).toMatchObject({ code: 'billing_checkout_failed', kind: 'conflict', retryable: false });
    expect(h.checkoutCreate).not.toHaveBeenCalled();
  });

  it('refuses to start checkout, never assuming Free, when billing cannot be read', async () => {
    h.discover.mockResolvedValue({ state: 'unknown', reason: 'provider_unavailable' });
    const response = await post(checkout, { offering: 'creator_pass' });
    expect(response.status).toBe(503);
    expect(h.checkoutCreate).not.toHaveBeenCalled();
  });

  it('does not treat a creator-support subscription or one already set to end as a plan', async () => {
    h.discover.mockResolvedValue(facts([
      sub({ id: 'sub_support', purpose: 'creator_support', offering: 'support_monthly' }),
      sub({ id: 'sub_ending', endsAtPeriodEnd: true }),
    ], ['cus_1']));
    expect((await post(checkout, { offering: 'designer_pass' })).status).toBe(200);
    expect(h.checkoutCreate).toHaveBeenCalledOnce();
  });

  it('reuses the stored customer, or the only known one, and drops the email prefill', async () => {
    h.user!.privateMetadata = { cardforgeStripeCustomerId: 'cus_stored' };
    await post(checkout, { offering: 'creator_pass' });
    expect(h.checkoutCreate.mock.calls[0][0]).toMatchObject({ customer: 'cus_stored' });
    expect(h.checkoutCreate.mock.calls[0][0]).not.toHaveProperty('customer_email');

    h.user!.privateMetadata = {};
    h.discover.mockResolvedValue(facts([], ['cus_only']));
    await post(checkout, { offering: 'creator_pass' });
    expect(h.checkoutCreate.mock.calls[1][0]).toMatchObject({ customer: 'cus_only' });
  });

  it('does not guess a customer when several are known and none is stored', async () => {
    h.discover.mockResolvedValue(facts([], ['cus_a', 'cus_b']));
    await post(checkout, { offering: 'creator_pass' });
    expect(h.checkoutCreate.mock.calls[0][0]).not.toHaveProperty('customer');
  });
});

describe('billing portal across several customers', () => {
  beforeEach(() => { h.user!.privateMetadata = { cardforgeStripeCustomerId: 'cus_winner' }; });

  it('still opens the entitlement customer by default', async () => {
    expect((await post(portal)).status).toBe(200);
    expect(h.portalCreate.mock.calls[0][0]).toMatchObject({ customer: 'cus_winner' });
  });

  it('opens another customer only when CardForge itself mapped it to this account', async () => {
    h.collect.mockResolvedValue(new Set(['cus_winner', 'cus_other']));
    expect((await post(portal, { customerId: 'cus_other' })).status).toBe(200);
    expect(h.portalCreate.mock.calls[0][0]).toMatchObject({ customer: 'cus_other' });
  });

  it('refuses a customer that is not this account\'s, and fails closed when the mapping is unreadable', async () => {
    h.collect.mockResolvedValue(new Set(['cus_winner']));
    const denied = await post(portal, { customerId: 'cus_someone_else' });
    expect(denied.status).toBe(403);
    h.collect.mockRejectedValue(new Error('ledger outage'));
    const unavailable = await post(portal, { customerId: 'cus_other' });
    expect(unavailable.status).toBe(503);
    expect(h.portalCreate).not.toHaveBeenCalled();
  });

  it('lists only the other open billing relationships, labelled by plan', async () => {
    h.discover.mockResolvedValue(facts([
      sub({ id: 'sub_w', customerId: 'cus_winner' }),
      sub({ id: 'sub_d', customerId: 'cus_other', offering: 'designer_pass', status: 'past_due' }),
    ], ['cus_winner', 'cus_other']));
    const body = await json(await portalOptions());
    expect(body).toEqual({ complete: true, options: [{ customerId: 'cus_other', label: 'Designer Pass', status: 'past_due' }] });
  });

  it('offers no extras, rather than an error, when billing cannot be read', async () => {
    h.discover.mockResolvedValue({ state: 'unknown', reason: 'mapping_unreadable' });
    expect(await json(await portalOptions())).toEqual({ complete: false, options: [] });
  });
});
