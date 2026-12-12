import { describe, expect, it } from 'vitest';

import {
  canBillingPurposeUpdateProductEntitlement,
  classifyBillingPurpose,
  classifySubscriptionBillingPurpose,
  listPaidProductSubscriptionIds,
  resolveCurrentProductEntitlement,
} from '@/features/billing/lib/billingPurpose';
import { getPastDueGraceEndsAt, PAST_DUE_GRACE_DAYS } from '@/features/billing/lib/billing';

const prices = {
  creatorPassPriceId: 'price_creator_pass',
  designerPassPriceId: 'price_designer_pass',
  supportMonthlyPriceIds: {
    100: 'price_support_1',
    500: 'price_support_5',
    1000: 'price_support_10',
    2000: 'price_support_20',
  },
  supportCurrency: 'usd',
};

describe('billing purpose classification', () => {
  it('accepts product access only when purpose, offering, mode, and price all match', () => {
    expect(classifyBillingPurpose({
      metadata: { billingPurpose: 'product_access', billingOffering: 'creator_pass' },
      mode: 'subscription',
      priceIds: ['price_creator_pass'],
      prices,
    })).toEqual({
      accepted: true,
      purpose: 'product_access',
      offering: 'creator_pass',
      reason: null,
    });

    expect(classifyBillingPurpose({
      metadata: { billingPurpose: 'product_access', billingOffering: 'designer_pass' },
      mode: 'subscription',
      priceIds: ['price_designer_pass'],
      prices,
    })).toEqual({
      accepted: true,
      purpose: 'product_access',
      offering: 'designer_pass',
      reason: null,
    });

    expect(classifyBillingPurpose({
      metadata: { billingPurpose: 'product_access', billingOffering: 'creator_pass' },
      mode: 'subscription',
      priceIds: ['price_designer_pass'],
      prices,
    })).toMatchObject({
      accepted: true,
      purpose: 'product_access',
      offering: 'designer_pass',
    });
  });

  it('accepts a bounded one-time amount and the four fixed monthly tiers', () => {
    expect(classifyBillingPurpose({
      metadata: { billingPurpose: 'creator_support', billingOffering: 'support_one_time' },
      mode: 'payment',
      priceIds: ['price_inline'],
      amountCents: 725,
      currency: 'usd',
      prices,
    }).accepted).toBe(true);

    for (const [amountCents, priceId] of [[100, 'price_support_1'], [500, 'price_support_5'], [1000, 'price_support_10'], [2000, 'price_support_20']] as const) {
      expect(classifyBillingPurpose({
        metadata: {
          billingPurpose: 'creator_support',
          billingOffering: 'support_monthly',
          supportTierAmountCents: String(amountCents),
        },
        mode: 'subscription',
        priceIds: [priceId],
        amountCents,
        currency: 'usd',
        prices,
      }).accepted).toBe(true);
    }
  });

  it('fails safely for missing purpose, wrong mode, or a mismatched price', () => {
    for (const input of [
      { metadata: {} as Record<string, string | null>, mode: 'subscription', priceIds: ['price_creator_pass'] },
      {
        metadata: { billingPurpose: 'creator_support', billingOffering: 'support_one_time' },
        mode: 'subscription',
        priceIds: ['price_inline'],
      },
      {
        metadata: { billingPurpose: 'creator_support', billingOffering: 'support_monthly' },
        mode: 'subscription',
        priceIds: ['price_creator_pass'],
      },
    ]) {
      const result = classifyBillingPurpose({ ...input, amountCents: 500, currency: 'usd', prices });
      expect(result.accepted).toBe(false);
      expect(result.purpose).toBe('unmatched');
    }
  });

  it('never lets creator support or unmatched events update product entitlement', () => {
    expect(canBillingPurposeUpdateProductEntitlement('product_access')).toBe(true);
    expect(canBillingPurposeUpdateProductEntitlement('creator_support')).toBe(false);
    expect(canBillingPurposeUpdateProductEntitlement('unmatched')).toBe(false);
  });

  it('classifies subscriptions from explicit metadata and a server-owned price', () => {
    expect(classifySubscriptionBillingPurpose({
      subscription: {
        metadata: {
          billingPurpose: 'creator_support',
          billingOffering: 'support_monthly',
          supportTierAmountCents: '500',
        },
        items: { data: [{ price: { id: 'price_support_5', unit_amount: 500, currency: 'usd' } }] },
      },
      prices,
    }).purpose).toBe('creator_support');
    expect(classifySubscriptionBillingPurpose({
      subscription: {
        metadata: {},
        items: { data: [{ price: { id: 'price_creator_pass' } }] },
      },
      prices,
    }).purpose).toBe('unmatched');
  });

  it('keeps access on a different active Creator Pass when an older subscription ends', () => {
    const ended = {
      id: 'sub_old',
      status: 'canceled',
      metadata: {
        clerkUserId: 'user_123',
        billingPurpose: 'product_access',
        billingOffering: 'creator_pass',
      },
      items: { data: [{ price: { id: 'price_creator_pass', unit_amount: 1000, currency: 'usd' } }] },
    };
    const active = {
      id: 'sub_new',
      status: 'active',
      metadata: {
        clerkUserId: 'user_123',
        billingPurpose: 'product_access',
        billingOffering: 'creator_pass',
      },
      items: { data: [{ price: { id: 'price_creator_pass', unit_amount: 1000, currency: 'usd' } }] },
    };

    expect(resolveCurrentProductEntitlement({
      current: ended,
      customerSubscriptions: [ended, active],
      prices,
    })).toEqual({ action: 'paid', subscription: active, graceEndsAt: null });
    expect(resolveCurrentProductEntitlement({
      current: ended,
      customerSubscriptions: [ended],
      prices,
    })).toEqual({ action: 'free', subscription: ended });
  });

  it('uses the retrieved current subscription status instead of an older event snapshot', () => {
    const current = {
      id: 'sub_123',
      status: 'canceled',
      metadata: {
        clerkUserId: 'user_123',
        billingPurpose: 'product_access',
        billingOffering: 'creator_pass',
      },
      items: { data: [{ price: { id: 'price_creator_pass', unit_amount: 1000, currency: 'usd' } }] },
    };

    expect(resolveCurrentProductEntitlement({
      current,
      customerSubscriptions: [current],
      prices,
    }).action).toBe('free');
  });

  describe('past_due payment grace', () => {
    const periodStart = Date.parse('2026-12-01T00:00:00Z') / 1000;
    const pastDue = (id = 'sub_due', offering = 'creator_pass', price = 'price_creator_pass') => ({
      id,
      status: 'past_due',
      metadata: { clerkUserId: 'user_123', billingPurpose: 'product_access', billingOffering: offering },
      items: { data: [{ current_period_start: periodStart, price: { id: price, unit_amount: 1000, currency: 'usd' } }] },
    });

    it('keeps paid access for PAST_DUE_GRACE_DAYS from the failed renewal and names when it ends', () => {
      const current = pastDue();
      const resolution = resolveCurrentProductEntitlement({
        current, customerSubscriptions: [current], prices, now: new Date('2026-12-05T00:00:00Z'),
      });
      expect(PAST_DUE_GRACE_DAYS).toBe(14);
      expect(resolution).toEqual({ action: 'paid', subscription: current, graceEndsAt: '2026-12-15T00:00:00.000Z' });
    });

    it('drops to Free once the grace has run out, even while Stripe leaves it past_due', () => {
      const current = pastDue();
      expect(resolveCurrentProductEntitlement({
        current, customerSubscriptions: [current], prices, now: new Date('2026-12-15T00:00:01Z'),
      })).toEqual({ action: 'free', subscription: current });
    });

    it('prefers a fully paid plan of the same tier over one on grace', () => {
      const due = pastDue('sub_a_due');
      const paid = { ...pastDue('sub_z_paid'), status: 'active' };
      const resolution = resolveCurrentProductEntitlement({
        current: due, customerSubscriptions: [due, paid], prices, now: new Date('2026-12-05T00:00:00Z'),
      });
      expect(resolution).toMatchObject({ action: 'paid', subscription: { id: 'sub_z_paid' }, graceEndsAt: null });
    });

    it('measures nothing when Stripe gave no period start', () => {
      expect(getPastDueGraceEndsAt({ status: 'past_due', items: { data: [{}] } })).toBeNull();
      expect(getPastDueGraceEndsAt({ status: 'active', items: { data: [{ current_period_start: periodStart }] } })).toBeNull();
    });

    it('lists every plan subscription that grants access so duplicates can be surfaced', () => {
      const due = pastDue('sub_due');
      const paid = { ...pastDue('sub_paid'), status: 'active' };
      const ended = { ...pastDue('sub_ended'), status: 'canceled' };
      expect(listPaidProductSubscriptionIds({
        clerkUserId: 'user_123', subscriptions: [due, paid, ended], prices, now: new Date('2026-12-05T00:00:00Z'),
      })).toEqual(['sub_due', 'sub_paid']);
    });
  });
});
