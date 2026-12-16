import { describe, expect, it } from 'vitest';

import { buildAccountPlanManagementProjection } from '@/features/account/lib/accountPlanManagement';

const readyFreeInput = {
  authConfigured: true,
  billingPlatformState: 'ready' as const,
  entitlementState: 'ready' as const,
  hasStripeCustomer: false,
  isSignedIn: true,
  plan: 'free' as const,
  stripePlan: 'free' as const,
  stripePaidThrough: null,
  rolePlan: 'free' as const,
  role: null,
  productAccessConfigured: true,
  designerPassConfigured: true,
};

describe('account plan and billing utility', () => {
  it('offers only server-configured Stripe checkout choices to a verified Free account', () => {
    expect(buildAccountPlanManagementProjection(readyFreeInput)).toEqual({
      canKeepPlan: false,
      canManageBilling: false,
      canSwitchPlan: false,
      currentPlanKey: 'free',
      planNote: null,
      showCheckout: true,
      showDesignerCheckout: true,
      surfaceState: 'ready',
    });
  });

  it('withholds financial actions when account access is unavailable instead of presenting Free', () => {
    expect(buildAccountPlanManagementProjection({
      ...readyFreeInput,
      entitlementState: 'unavailable',
    })).toMatchObject({
      canManageBilling: false,
      currentPlanKey: undefined,
      showCheckout: false,
      showDesignerCheckout: false,
      surfaceState: 'unavailable',
    });
  });

  it('keeps the Stripe portal available for a verified paid customer when checkout status is unavailable', () => {
    expect(buildAccountPlanManagementProjection({
      ...readyFreeInput,
      billingPlatformState: 'unavailable',
      hasStripeCustomer: true,
      plan: 'designer',
      stripePlan: 'designer',
    })).toMatchObject({
      canManageBilling: true,
      canSwitchPlan: true,
      currentPlanKey: 'designer',
      showCheckout: false,
      showDesignerCheckout: false,
      surfaceState: 'ready',
    });
  });

  it('never offers checkout, a plan switch or Stripe\'s renew while a role already gives Designer, so nobody pays twice', () => {
    for (const role of ['owner', 'contributor'] as const) {
      const projection = buildAccountPlanManagementProjection({
        ...readyFreeInput,
        hasStripeCustomer: true,
        plan: 'designer',
        stripePlan: 'creator',
        stripePaidThrough: '2027-01-15T00:00:00.000Z',
        rolePlan: 'designer',
        role,
      });
      expect(projection).toMatchObject({
        canKeepPlan: false,
        canManageBilling: false,
        canSwitchPlan: false,
        currentPlanKey: 'designer',
        showCheckout: false,
        showDesignerCheckout: false,
      });
      expect(projection.planNote).toBe(role === 'owner'
        ? 'Your Owner role includes Designer Pass.'
        : 'Your contributor role includes Designer Pass.');
    }
  });

  it('offers Keep my plan instead of a plan switch once a Stripe plan is set to end, and keeps switching for a payer who also holds a grant', () => {
    expect(buildAccountPlanManagementProjection({
      ...readyFreeInput,
      hasStripeCustomer: true,
      plan: 'creator',
      stripePlan: 'creator',
      stripePaidThrough: '2027-01-15T00:00:00.000Z',
    })).toMatchObject({ canKeepPlan: true, canManageBilling: true, canSwitchPlan: false });
    expect(buildAccountPlanManagementProjection({
      ...readyFreeInput,
      hasStripeCustomer: true,
      plan: 'designer',
      stripePlan: 'creator',
    })).toMatchObject({ canKeepPlan: false, canManageBilling: true, canSwitchPlan: true });
  });
});
