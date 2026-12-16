import { describe, expect, it } from 'vitest';

import {
  buildBillingPortalSessionParams,
  buildCreatorSupportCheckoutSessionParams,
  buildProductAccessCheckoutSessionParams,
  buildStripePaidAccessMetadata,
  buildStripeRevokedAccessMetadata,
  getBillingConfigStatus,
  getCreatorSupportOfferConfiguration,
  getStripeCustomerIdFromMetadata,
  normalizeProductAccessOffering,
  normalizeCreatorSupportOffering,
  normalizeSupportMonthlyAmountCents,
  normalizeSupportOneTimeAmountCents,
  shouldGrantAccessForStripeSubscriptionStatus,
  shouldRevokeStripePaidAccessForSubscription,
  shouldRevokeAccessForStripeSubscriptionStatus,
  validateCreatorSupportPrice,
} from '@/features/billing/lib/billing';

describe('billing', () => {
  it('reports Stripe checkout as configured only when secret key, price, and app URL exist', () => {
    expect(getBillingConfigStatus({
      STRIPE_SECRET_KEY: 'sk_test_123',
      STRIPE_CREATOR_PASS_PRICE_ID: 'price_123',
      STRIPE_DESIGNER_PASS_PRICE_ID: 'price_designer',
      STRIPE_SUPPORT_MONTHLY_1_PRICE_ID: 'price_support_1',
      STRIPE_SUPPORT_MONTHLY_5_PRICE_ID: 'price_support_5',
      STRIPE_SUPPORT_MONTHLY_10_PRICE_ID: 'price_support_10',
      STRIPE_SUPPORT_MONTHLY_20_PRICE_ID: 'price_support_20',
      STRIPE_SUPPORT_CURRENCY: 'usd',
      STRIPE_SUPPORT_PORTAL_URL: 'https://billing.stripe.com/p/login/test',
      STRIPE_WEBHOOK_SECRET: 'whsec_123',
      NEXT_PUBLIC_APP_URL: 'https://cardforge.example',
    })).toEqual({
      designerPassConfigured: true,
      productAccessConfigured: true,
      supportOneTimeConfigured: true,
      supportMonthlyConfigured: true,
      supportConfigured: true,
      webhookConfigured: true,
      missingProductAccess: [],
      missingDesignerPass: [],
      missingSupport: [],
    });

    expect(getBillingConfigStatus({
      STRIPE_SECRET_KEY: 'sk_test_123',
    })).toEqual({
      designerPassConfigured: false,
      productAccessConfigured: false,
      supportOneTimeConfigured: false,
      supportMonthlyConfigured: false,
      supportConfigured: false,
      webhookConfigured: false,
      missingProductAccess: ['STRIPE_CREATOR_PASS_PRICE_ID', 'NEXT_PUBLIC_APP_URL'],
      missingDesignerPass: ['STRIPE_DESIGNER_PASS_PRICE_ID', 'NEXT_PUBLIC_APP_URL'],
      missingSupport: [
        'STRIPE_SUPPORT_MONTHLY_1_PRICE_ID',
        'STRIPE_SUPPORT_MONTHLY_5_PRICE_ID',
        'STRIPE_SUPPORT_MONTHLY_10_PRICE_ID',
        'STRIPE_SUPPORT_MONTHLY_20_PRICE_ID',
        'STRIPE_SUPPORT_CURRENCY',
        'STRIPE_SUPPORT_PORTAL_URL',
        'NEXT_PUBLIC_APP_URL',
      ],
    });

    expect(getBillingConfigStatus({
      STRIPE_SECRET_KEY: 'sk_test_123',
      STRIPE_CREATOR_PASS_PRICE_ID: 'price_123',
      NEXT_PUBLIC_APP_URL: 'https://mpmmhjjhdxjedbmuctiv.supabase.co',
      VERCEL_PROJECT_PRODUCTION_URL: 'card-forge-snowy.vercel.app',
    })).toEqual({
      designerPassConfigured: false,
      productAccessConfigured: true,
      supportOneTimeConfigured: false,
      supportMonthlyConfigured: false,
      supportConfigured: false,
      webhookConfigured: false,
      missingProductAccess: [],
      missingDesignerPass: ['STRIPE_DESIGNER_PASS_PRICE_ID'],
      missingSupport: [
        'STRIPE_SUPPORT_MONTHLY_1_PRICE_ID',
        'STRIPE_SUPPORT_MONTHLY_5_PRICE_ID',
        'STRIPE_SUPPORT_MONTHLY_10_PRICE_ID',
        'STRIPE_SUPPORT_MONTHLY_20_PRICE_ID',
        'STRIPE_SUPPORT_CURRENCY',
        'STRIPE_SUPPORT_PORTAL_URL',
      ],
    });
  });

  it('builds a subscription Checkout session that returns to the local-first app', () => {
    expect(buildProductAccessCheckoutSessionParams({
      appUrl: 'https://cardforge.example/',
      priceId: 'price_123',
      userId: 'user_123',
      email: 'maker@example.com',
    })).toMatchObject({
      mode: 'subscription',
      customer_email: 'maker@example.com',
      client_reference_id: 'user_123',
      line_items: [{ price: 'price_123', quantity: 1 }],
      success_url: 'https://cardforge.example/account?section=profile&utility=billing&checkout=success&checkout_session={CHECKOUT_SESSION_ID}',
      cancel_url: 'https://cardforge.example/account?section=profile&utility=billing&checkout=cancelled',
      metadata: {
        clerkUserId: 'user_123',
        billingPurpose: 'product_access',
        billingOffering: 'creator_pass',
        checkoutReturnTo: '/account?section=profile&utility=billing',
        storageModel: 'local-only',
      },
      subscription_data: {
        metadata: {
          clerkUserId: 'user_123',
          billingPurpose: 'product_access',
          billingOffering: 'creator_pass',
          checkoutReturnTo: '/account?section=profile&utility=billing',
        },
      },
    });
  });

  it('returns checkout to the exact safe account context', () => {
    const session = buildProductAccessCheckoutSessionParams({
      appUrl: 'https://cardforge.example/',
      priceId: 'price_123',
      returnTo: '/account?focus=set%3Aalpha&tool=output#artifact',
      userId: 'user_123',
    });

    expect(session.success_url).toBe('https://cardforge.example/account?focus=set%3Aalpha&tool=output&checkout=success&checkout_session={CHECKOUT_SESSION_ID}#artifact');
    expect(session.cancel_url).toBe('https://cardforge.example/account?focus=set%3Aalpha&tool=output&checkout=cancelled#artifact');
  });

  it('builds Designer Pass checkout from the server-owned price and preserves the paid plan', () => {
    expect(normalizeProductAccessOffering('designer_pass')).toBe('designer_pass');
    expect(normalizeProductAccessOffering('unknown')).toBeNull();
    expect(buildProductAccessCheckoutSessionParams({
      appUrl: 'https://cardforge.example/',
      offering: 'designer_pass',
      priceId: 'price_designer',
      userId: 'user_123',
      email: 'designer@example.com',
    })).toMatchObject({
      mode: 'subscription',
      line_items: [{ price: 'price_designer', quantity: 1 }],
      metadata: {
        billingPurpose: 'product_access',
        billingOffering: 'designer_pass',
      },
      subscription_data: {
        metadata: {
          billingPurpose: 'product_access',
          billingOffering: 'designer_pass',
        },
      },
    });

    expect(buildStripePaidAccessMetadata({
      paidPlan: 'designer',
      stripeSubscriptionId: 'sub_designer',
    })).toMatchObject({
      cardforgePaidPlan: 'designer',
      cardforgeStripeSubscriptionId: 'sub_designer',
    });
  });

  it('builds one-time and monthly creator support without product entitlement metadata', () => {
    expect(buildCreatorSupportCheckoutSessionParams({
      appUrl: 'https://cardforge.example/',
      offering: 'support_one_time',
      amountCents: 725,
      currency: 'usd',
      email: 'supporter@example.com',
    })).toMatchObject({
      mode: 'payment',
      customer_creation: 'always',
      customer_email: 'supporter@example.com',
      line_items: [{
        price_data: {
          currency: 'usd',
          unit_amount: 725,
          product_data: { name: 'Support Cameron — one time' },
        },
        quantity: 1,
      }],
      success_url: 'https://cardforge.example/cameron?payment=success#support',
      cancel_url: 'https://cardforge.example/cameron?payment=cancelled#support',
      metadata: {
        billingPurpose: 'creator_support',
        billingOffering: 'support_one_time',
      },
      payment_intent_data: {
        metadata: {
          billingPurpose: 'creator_support',
          billingOffering: 'support_one_time',
        },
      },
    });

    expect(buildCreatorSupportCheckoutSessionParams({
      appUrl: 'https://cardforge.example',
      priceId: 'price_monthly',
      offering: 'support_monthly',
      amountCents: 1000,
      currency: 'usd',
      userId: 'user_optional',
    })).toMatchObject({
      mode: 'subscription',
      line_items: [{ price: 'price_monthly', quantity: 1 }],
      metadata: {
        billingPurpose: 'creator_support',
        billingOffering: 'support_monthly',
        supportTierAmountCents: '1000',
        clerkUserId: 'user_optional',
      },
      subscription_data: {
        metadata: {
          billingPurpose: 'creator_support',
          billingOffering: 'support_monthly',
          supportTierAmountCents: '1000',
          clerkUserId: 'user_optional',
        },
      },
    });
  });

  it('normalizes support configuration and validates the Stripe price before checkout', () => {
    const offers = getCreatorSupportOfferConfiguration({
      STRIPE_SECRET_KEY: 'sk_test_123',
      STRIPE_SUPPORT_MONTHLY_1_PRICE_ID: 'price_1',
      STRIPE_SUPPORT_MONTHLY_5_PRICE_ID: 'price_5',
      STRIPE_SUPPORT_MONTHLY_10_PRICE_ID: 'price_10',
      STRIPE_SUPPORT_MONTHLY_20_PRICE_ID: 'price_20',
      STRIPE_SUPPORT_CURRENCY: 'USD',
      STRIPE_SUPPORT_PORTAL_URL: 'https://billing.stripe.com/p/login/test',
      NEXT_PUBLIC_APP_URL: 'https://cardforge.example',
    });
    expect(offers).toEqual({
      currency: 'usd',
      oneTimeMinimumCents: 100,
      oneTimeMaximumCents: 100000,
      oneTimePresetCents: 500,
      portalUrl: 'https://billing.stripe.com/p/login/test',
      monthlyPriceIds: {
        100: 'price_1',
        500: 'price_5',
        1000: 'price_10',
        2000: 'price_20',
      },
    });
    expect(getCreatorSupportOfferConfiguration({
      STRIPE_SUPPORT_MONTHLY_1_PRICE_ID: 'price_1',
      STRIPE_SUPPORT_MONTHLY_5_PRICE_ID: 'price_5',
      STRIPE_SUPPORT_MONTHLY_10_PRICE_ID: 'price_10',
      STRIPE_SUPPORT_MONTHLY_20_PRICE_ID: 'price_20',
      STRIPE_SUPPORT_CURRENCY: 'usd',
      STRIPE_SUPPORT_PORTAL_URL: 'https://billing.stripe.com/p/login/test',
      NEXT_PUBLIC_APP_URL: 'https://cardforge.example',
    })).toBeNull();
    expect(normalizeCreatorSupportOffering('support_one_time')).toBe('support_one_time');
    expect(normalizeCreatorSupportOffering('creator_pass')).toBeNull();
    expect(normalizeSupportOneTimeAmountCents(100)).toBe(100);
    expect(normalizeSupportOneTimeAmountCents(100_000)).toBe(100_000);
    expect(normalizeSupportOneTimeAmountCents(99)).toBeNull();
    expect(normalizeSupportOneTimeAmountCents(100_001)).toBeNull();
    expect(normalizeSupportOneTimeAmountCents(125.5)).toBeNull();
    expect(normalizeSupportMonthlyAmountCents(100)).toBe(100);
    expect(normalizeSupportMonthlyAmountCents(500)).toBe(500);
    expect(normalizeSupportMonthlyAmountCents(1000)).toBe(1000);
    expect(normalizeSupportMonthlyAmountCents(2000)).toBe(2000);
    expect(normalizeSupportMonthlyAmountCents(1500)).toBeNull();
    expect(validateCreatorSupportPrice({
      offering: 'support_monthly',
      amountCents: 1000,
      configured: offers!,
      price: {
        id: 'price_10',
        active: true,
        currency: 'usd',
        unit_amount: 1000,
        recurring: { interval: 'month' },
      },
    })).toBe(true);
    expect(validateCreatorSupportPrice({
      offering: 'support_monthly',
      amountCents: 1000,
      configured: offers!,
      price: {
        id: 'price_10',
        active: true,
        currency: 'usd',
        unit_amount: 1000,
        recurring: { interval: 'year' },
      },
    })).toBe(false);
  });

  it('builds a customer billing portal session that returns to the exact safe Profile context', () => {
    expect(buildBillingPortalSessionParams({
      appUrl: 'https://cardforge.example/',
      customerId: 'cus_123',
      returnTo: '/account?section=profile&utility=billing&focus=set%3Aalpha#account-and-billing',
    })).toEqual({
      customer: 'cus_123',
      return_url: 'https://cardforge.example/account?section=profile&utility=billing&focus=set%3Aalpha#account-and-billing',
    });
    expect(buildBillingPortalSessionParams({
      appUrl: 'https://cardforge.example/', customerId: 'cus_123', returnTo: 'https://attacker.example/',
    }).return_url).toBe('https://cardforge.example/account?section=profile&utility=billing');
  });

  it('reads a Stripe customer id only from trusted private metadata', () => {
    expect(getStripeCustomerIdFromMetadata({
      cardforgeStripeCustomerId: 'cus_123',
    })).toBe('cus_123');
    expect(getStripeCustomerIdFromMetadata({
      cardforgeStripeCustomerId: '  ',
    })).toBeNull();
    expect(getStripeCustomerIdFromMetadata({
      cardforgeStripeCustomerId: 123,
    })).toBeNull();
  });

  it('writes only the Stripe plan fields and clears the retired access fields', () => {
    const patch = buildStripePaidAccessMetadata({
      existingMetadata: { cardforgeOwnerCommercialPlan: 'designer', cardforgeAccessExpiresAt: '2026-08-01T00:00:00.000Z' },
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      stripeCheckoutSessionId: 'cs_123',
    });
    // A deep-merge patch: an Owner grant or a role is never part of it, so Stripe cannot change them.
    expect(patch).not.toHaveProperty('cardforgeOwnerCommercialPlan');
    expect(patch).not.toHaveProperty('cardforgeAuthorityRoles');
    expect(patch).toMatchObject({
      cardforgePaidPlan: 'creator',
      cardforgeAccess: null,
      cardforgeCommercialPlan: null,
      cardforgeAccessExpiresAt: null,
      cardforgeStripeEndsAtPeriodEnd: false,
      cardforgeStripeCustomerId: 'cus_123',
      cardforgeStripeSubscriptionId: 'sub_123',
      cardforgeStripeCheckoutSessionId: 'cs_123',
    });
  });

  it('ends only the Stripe plan and never touches an Owner grant or a role', () => {
    const patch = buildStripeRevokedAccessMetadata({
      cardforgePaidPlan: 'creator',
      cardforgeOwnerCommercialPlan: 'creator',
      cardforgeAuthorityRoles: ['contributor'],
      cardforgeStripeSubscriptionId: 'sub_123',
    });
    expect(patch).toMatchObject({ cardforgePaidPlan: null, cardforgeStripeGraceEndsAt: null, cardforgeStripeEndsAtPeriodEnd: null, cardforgeStripePaidThroughAt: null });
    expect(patch).not.toHaveProperty('cardforgeOwnerCommercialPlan');
    expect(patch).not.toHaveProperty('cardforgeAuthorityRoles');
    expect(patch).not.toHaveProperty('cardforgeStripeSubscriptionId');
  });

  it('records a scheduled cancel so People can see a plan that will not renew', () => {
    expect(buildStripePaidAccessMetadata({ paidPlan: 'creator', stripeSubscriptionId: 'sub_1', stripeEndsAtPeriodEnd: true, stripePaidThroughAt: '2027-01-15T00:00:00.000Z' }))
      .toMatchObject({ cardforgeStripeEndsAtPeriodEnd: true, cardforgeStripePaidThroughAt: '2027-01-15T00:00:00.000Z' });
    // A plan that renews again has no end date.
    expect(buildStripePaidAccessMetadata({ paidPlan: 'creator', stripeSubscriptionId: 'sub_1', stripeEndsAtPeriodEnd: false, stripePaidThroughAt: '2027-01-15T00:00:00.000Z' }))
      .toMatchObject({ cardforgeStripeEndsAtPeriodEnd: false, cardforgeStripePaidThroughAt: null });
  });

  it('does not let an older subscription revoke a newer stored Creator Pass', () => {
    expect(shouldRevokeStripePaidAccessForSubscription({
      cardforgeStripeSubscriptionId: 'sub_new',
    }, 'sub_old')).toBe(false);
    expect(shouldRevokeStripePaidAccessForSubscription({
      cardforgeStripeSubscriptionId: 'sub_current',
    }, 'sub_current')).toBe(true);
    expect(shouldRevokeStripePaidAccessForSubscription({}, 'sub_current')).toBe(false);
  });

  it('maps Stripe subscription statuses to entitlement actions', () => {
    expect(shouldGrantAccessForStripeSubscriptionStatus('active')).toBe(true);
    expect(shouldGrantAccessForStripeSubscriptionStatus('trialing')).toBe(true);
    expect(shouldGrantAccessForStripeSubscriptionStatus('past_due')).toBe(false);

    expect(shouldRevokeAccessForStripeSubscriptionStatus('canceled')).toBe(true);
    expect(shouldRevokeAccessForStripeSubscriptionStatus('incomplete_expired')).toBe(true);
    expect(shouldRevokeAccessForStripeSubscriptionStatus('unpaid')).toBe(true);
    expect(shouldRevokeAccessForStripeSubscriptionStatus('active')).toBe(false);
  });
});
