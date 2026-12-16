import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  roleEntitlement: { planSources: { role: 'free' }, role: null } as { planSources: { role: string }; role: string | null },
  user: null as null | { id: string; privateMetadata: Record<string, unknown> },
  discover: vi.fn(),
  sync: vi.fn(),
  retrieve: vi.fn(),
  update: vi.fn(),
  preview: vi.fn(),
  priceRetrieve: vi.fn(),
}));

vi.mock('@clerk/nextjs/server', () => ({ currentUser: async () => h.user }));
vi.mock('@/features/account/server', () => ({ isClerkAuthConfigured: () => true, getCardforgeEntitlementForUserId: async () => h.roleEntitlement }));
vi.mock('stripe', () => ({
  default: class {
    subscriptions = { retrieve: h.retrieve, update: h.update };
    invoices = { createPreview: h.preview };
    prices = { retrieve: h.priceRetrieve };
  },
}));
vi.mock('@/features/billing/server', async () => ({
  ...await vi.importActual<object>('@/features/billing/lib/billing'),
  discoverAccountBilling: h.discover,
}));
vi.mock('@/features/billing/server/syncSubscriptionAccess', () => ({ syncSubscriptionAccess: h.sync }));

import { POST } from '@/app/api/billing/plan-change/route';

type PreviewParams = { subscription_details: { proration_date: number } };
const sub = (overrides: Record<string, unknown> = {}) => ({
  id: 'sub_1', customerId: 'cus_1', status: 'active', endsAtPeriodEnd: false, livemode: false,
  purpose: 'product_access', offering: 'creator_pass', ...overrides,
});
const open = (subs: ReturnType<typeof sub>[]) => ({ state: 'live', endingSubscriptions: [], customerIds: ['cus_1'], openSubscriptions: subs });
const call = async (body: Record<string, unknown>) => {
  const response = await POST(new Request('https://cardforge.example/api/billing/plan-change', { method: 'POST', body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() as { error: { nextAction?: string }; [key: string]: unknown } };
};

beforeEach(() => {
  vi.resetAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  process.env.STRIPE_CREATOR_PASS_PRICE_ID = 'price_creator';
  process.env.STRIPE_DESIGNER_PASS_PRICE_ID = 'price_designer';
  process.env.NEXT_PUBLIC_APP_URL = 'https://cardforge.example';
  h.user = { id: 'user_1', privateMetadata: {} };
  h.roleEntitlement = { planSources: { role: 'free' }, role: null };
  h.discover.mockResolvedValue(open([sub()]));
  h.retrieve.mockResolvedValue({ items: { data: [{ id: 'si_1', current_period_end: 1900000000 }] } });
  h.priceRetrieve.mockResolvedValue({ unit_amount: 1999 });
  h.update.mockResolvedValue({ id: 'sub_1', status: 'active' });
  h.sync.mockResolvedValue('paid');
});

describe('in-app plan change', () => {
  it('refuses a plan change while the contributor role includes Designer Pass, so nobody pays twice', async () => {
    h.roleEntitlement = { planSources: { role: 'designer' }, role: 'contributor' };
    const result = await call({ offering: 'designer_pass', confirm: true });
    expect(result.status).toBe(409);
    expect(JSON.stringify(result.body)).toContain('Your contributor role includes Designer Pass.');
    expect(h.update).not.toHaveBeenCalled();
  });

  it('previews an upgrade as an amount due today and the new renewal price', async () => {
    h.preview.mockImplementation(async (params: PreviewParams) => ({
      currency: 'usd',
      lines: { data: [
        { amount: -450, period: { start: params.subscription_details.proration_date } },
        { amount: 1000, period: { start: params.subscription_details.proration_date } },
        { amount: 1999, period: { start: 1999999999 } },
      ] },
    }));
    const { status, body } = await call({ offering: 'designer_pass', confirm: false });
    expect(status).toBe(200);
    expect(body).toMatchObject({ dueNow: 550, creditOnNextInvoice: 0, renewalAmount: 1999, currency: 'usd', renewsAt: 1900000000 });
    expect(h.preview.mock.calls[0][0].subscription_details).toMatchObject({ proration_behavior: 'always_invoice', items: [{ id: 'si_1', price: 'price_designer' }] });
    expect(h.update).not.toHaveBeenCalled();
  });

  it('previews a downgrade as a credit on the next invoice', async () => {
    h.discover.mockResolvedValue(open([sub({ offering: 'designer_pass' })]));
    h.preview.mockResolvedValue({ currency: 'usd', lines: { data: [{ amount: -900, period: { start: 1 } }] } });
    h.preview.mockImplementation(async (params: PreviewParams) => ({ currency: 'usd', lines: { data: [{ amount: -900, period: { start: params.subscription_details.proration_date } }] } }));
    const { body } = await call({ offering: 'creator_pass', confirm: false });
    expect(body).toMatchObject({ dueNow: 0, creditOnNextInvoice: 900 });
  });

  it('applies the change on the existing subscription item and projects access immediately', async () => {
    const { status, body } = await call({ offering: 'designer_pass', confirm: true });
    expect(status).toBe(200);
    expect(body).toMatchObject({ offering: 'designer_pass', accessUpdated: true });
    const [id, params] = h.update.mock.calls[0];
    expect(id).toBe('sub_1');
    expect(params).toMatchObject({ items: [{ id: 'si_1', price: 'price_designer' }], proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete', metadata: { billingOffering: 'designer_pass' } });
    expect(h.sync).toHaveBeenCalledWith('sub_1', expect.anything());
  });

  it('still reports success when only the access projection lags behind Stripe', async () => {
    h.sync.mockRejectedValue(new Error('lock busy'));
    const { status, body } = await call({ offering: 'designer_pass', confirm: true });
    expect(status).toBe(200);
    expect(body.accessUpdated).toBe(false);
  });

  it.each([
    ['same plan', [sub()], 'creator_pass'],
    ['a subscription set to end', [sub({ endsAtPeriodEnd: true })], 'designer_pass'],
    ['a past-due subscription', [sub({ status: 'past_due' })], 'designer_pass'],
    ['no subscription', [], 'designer_pass'],
  ])('refuses with a conflict and a next step for %s', async (_name, subs, offering) => {
    h.discover.mockResolvedValue(open(subs as ReturnType<typeof sub>[]));
    const { status, body } = await call({ offering, confirm: true });
    expect(status).toBe(409);
    expect(body.error.nextAction).toBeTruthy();
    expect(h.update).not.toHaveBeenCalled();
  });

  it('does not change the plan when billing cannot be read', async () => {
    h.discover.mockResolvedValue({ state: 'unknown' });
    const { status } = await call({ offering: 'designer_pass', confirm: true });
    expect(status).toBe(503);
    expect(h.update).not.toHaveBeenCalled();
  });

  it('requires sign-in', async () => {
    h.user = null;
    expect((await call({ offering: 'designer_pass' })).status).toBe(401);
  });
});
