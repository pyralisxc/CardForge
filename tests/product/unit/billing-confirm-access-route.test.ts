import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: null as null | { id: string; privateMetadata: Record<string, unknown> },
  discover: vi.fn(),
  sync: vi.fn(),
  retrieveSession: vi.fn(),
}));

vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => h.user }));
vi.mock('@/features/account/server', () => ({ isClerkAuthConfigured: () => true }));
vi.mock('@/features/billing/server', () => ({ discoverAccountBilling: h.discover }));
vi.mock('@/features/billing/server/stripeClient', () => ({ createStripeClient: () => ({ checkout: { sessions: { retrieve: h.retrieveSession } } }) }));
vi.mock('@/features/billing/server/syncSubscriptionAccess', async () => {
  class BillingEntitlementBusyError extends Error {}
  return { BillingEntitlementBusyError, syncSubscriptionAccess: h.sync };
});

import { POST } from '@/app/api/billing/confirm-access/route';
import { BillingEntitlementBusyError } from '@/features/billing/server/syncSubscriptionAccess';

const confirm = async (body: Record<string, unknown> = {}) => {
  const response = await POST(new Request('https://cardforge.example/api/billing/confirm-access', { method: 'POST', body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() as Record<string, unknown> };
};
const plan = (overrides: Record<string, unknown> = {}) => ({ id: 'sub_1', status: 'active', purpose: 'product_access', endsAtPeriodEnd: false, ...overrides });

beforeEach(() => {
  vi.resetAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  h.user = { id: 'user_1', privateMetadata: {} };
  h.discover.mockResolvedValue({ state: 'clear', customerIds: [], openSubscriptions: [], endingSubscriptions: [] });
  h.sync.mockResolvedValue('paid');
});

describe('confirming a plan after checkout returns', () => {
  it('projects the returned session\'s subscription before any webhook has mapped the customer', async () => {
    h.retrieveSession.mockResolvedValue({ id: 'cs_1', status: 'complete', subscription: 'sub_new', client_reference_id: 'user_1', metadata: { billingPurpose: 'product_access' } });
    expect(await confirm({ checkoutSessionId: 'cs_1' })).toEqual({ status: 200, body: { state: 'confirmed' } });
    expect(h.sync).toHaveBeenCalledWith('sub_new', expect.anything(), 'cs_1');
    expect(h.discover).not.toHaveBeenCalled();
  });

  it('ignores a session started by another account', async () => {
    h.retrieveSession.mockResolvedValue({ id: 'cs_1', status: 'complete', subscription: 'sub_theirs', client_reference_id: 'user_other', metadata: { billingPurpose: 'product_access' } });
    expect((await confirm({ checkoutSessionId: 'cs_1' })).body).toEqual({ state: 'none' });
    expect(h.sync).not.toHaveBeenCalled();
  });

  it('reports pending, not Free, while another update holds the account', async () => {
    h.discover.mockResolvedValue({ state: 'live', customerIds: ['cus_1'], openSubscriptions: [plan({ status: 'past_due' })], blocking: [], endingSubscriptions: [] });
    h.sync.mockRejectedValue(new BillingEntitlementBusyError());
    expect(await confirm()).toEqual({ status: 200, body: { state: 'pending', retryAfterSeconds: 3 } });
  });

  it('fails as unavailable when billing cannot be read', async () => {
    h.discover.mockResolvedValue({ state: 'unknown', reason: 'provider_unavailable' });
    const result = await confirm();
    expect(result.status).toBe(503);
    expect(result.body).toMatchObject({ error: { code: 'account_entitlement_unavailable', retryable: true } });
  });

  it('says none only when Stripe holds no plan for the account', async () => {
    h.discover.mockResolvedValue({ state: 'live', customerIds: ['cus_1'], openSubscriptions: [plan({ purpose: 'creator_support' })], blocking: [], endingSubscriptions: [] });
    expect((await confirm()).body).toEqual({ state: 'none' });
  });
});
