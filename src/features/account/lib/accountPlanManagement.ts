import type { Plan, RoleTag } from '@/domain/entitlements';
import type { McpUsagePlanKey } from '@/features/mcp-usage/client/plans';

export type AccountEntitlementState = 'loading' | 'ready' | 'unavailable';
export type BillingPlatformState = 'loading' | 'ready' | 'unavailable';

export interface AccountPlanManagementProjection {
  /** Opening Stripe's billing page. Never while a role gives Designer: its renew would charge again. */
  canManageBilling: boolean;
  /** A Stripe plan that will not renew and that the account can still keep through Stripe's own resume. */
  canKeepPlan: boolean;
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
  stripePlan,
  stripePaidThrough,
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
  /** The Stripe plan on its own, whatever plan wins. */
  stripePlan: Plan;
  stripePaidThrough: string | null;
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
  const hasStripePlan = stripePlan !== 'free';
  // Stripe's page could renew a paid plan the role already covers.
  const canManageBilling = entitlementReady && isSignedIn && hasStripeCustomer && !(roleGivesDesigner && hasStripePlan);

  return {
    canManageBilling,
    canKeepPlan: canManageBilling && !roleGivesDesigner && hasStripePlan && stripePaidThrough !== null,
    canSwitchPlan: canManageBilling && !roleGivesDesigner && hasStripePlan && stripePaidThrough === null,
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
