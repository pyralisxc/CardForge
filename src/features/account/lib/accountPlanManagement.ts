import type { Plan, PlanSource, RoleTag } from '@/domain/entitlements';
import type { McpUsagePlanKey } from '@/features/mcp-usage/client/plans';

export type AccountEntitlementState = 'loading' | 'ready' | 'unavailable';
export type BillingPlatformState = 'loading' | 'ready' | 'unavailable';

export interface AccountPlanManagementProjection {
  canManageBilling: boolean;
  /** Switching between paid plans in Stripe. Never while the role already gives Designer. */
  canSwitchPlan: boolean;
  /** Every signed-in account sees its plan marked, the Owner and Contributors too. */
  currentPlanKey?: McpUsagePlanKey;
  /** Shown beside the plan when it comes from the account's role. */
  planNote: string | null;
  showCheckout: boolean;
  showDesignerCheckout: boolean;
  surfaceState: 'authentication-unconfigured' | AccountEntitlementState;
}

const ROLE_PLAN_NOTES: Record<Exclude<RoleTag, null>, string> = {
  owner: 'Your Owner role includes Designer Pass.',
  contributor: 'Your contributor role includes Designer Pass.',
};

export function buildAccountPlanManagementProjection({
  authConfigured,
  billingPlatformState,
  entitlementState,
  hasStripeCustomer,
  isSignedIn,
  plan,
  planSource,
  rolePlan,
  role,
  productAccessConfigured,
  designerPassConfigured,
}: {
  authConfigured: boolean;
  billingPlatformState: BillingPlatformState;
  entitlementState: AccountEntitlementState;
  hasStripeCustomer: boolean;
  isSignedIn: boolean;
  plan: Plan;
  planSource: PlanSource;
  rolePlan: Plan;
  role: RoleTag;
  productAccessConfigured: boolean;
  designerPassConfigured: boolean;
}): AccountPlanManagementProjection {
  const surfaceState = !authConfigured ? 'authentication-unconfigured' : entitlementState;
  const entitlementReady = surfaceState === 'ready';
  // A role that gives Designer leaves nothing to buy: checkout and plan
  // changes would charge for what the account already has.
  const roleGivesDesigner = rolePlan === 'designer';
  const canStartCheckout = entitlementReady && isSignedIn && plan === 'free' && !roleGivesDesigner;
  const canManageBilling = entitlementReady && isSignedIn && hasStripeCustomer;

  return {
    canManageBilling,
    canSwitchPlan: canManageBilling && planSource === 'stripe' && !roleGivesDesigner,
    currentPlanKey: entitlementReady && isSignedIn ? plan : undefined,
    planNote: entitlementReady && role && roleGivesDesigner ? ROLE_PLAN_NOTES[role] : null,
    showCheckout: canStartCheckout
      && billingPlatformState === 'ready'
      && productAccessConfigured,
    showDesignerCheckout: canStartCheckout
      && billingPlatformState === 'ready'
      && designerPassConfigured,
    surfaceState,
  };
}
