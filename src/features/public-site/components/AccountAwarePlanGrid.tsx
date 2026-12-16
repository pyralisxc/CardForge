"use client";

import { useAccountEntitlement } from '@/features/account/client';
import { PlanChoiceGrid, type McpAllowance, type McpUsagePlanKey, type PlanLimitsNote } from '@/features/mcp-usage/client/plans';

/**
 * Plan cards that know who is looking: a signed-in account sees its own plan
 * marked current and the right action on every other card.
 */
export function AccountAwarePlanGrid({ plans, limitsNote }: { plans: McpAllowance[]; limitsNote?: PlanLimitsNote }) {
  const account = useAccountEntitlement();
  const signedIn = account.isSignedIn && account.entitlementStatus === 'ready';
  // Plan changes go through Stripe while the account has a renewing Stripe
  // plan and no role already gives Designer.
  const hasSubscription = signedIn && account.hasStripeCustomer && account.planSources.stripe !== 'free'
    && account.stripePaidThrough === null && account.planSources.role === 'free';
  const currentPlanKey: McpUsagePlanKey | undefined = signedIn ? account.plan : undefined;
  return (
    <PlanChoiceGrid
      plans={plans}
      currentPlanKey={currentPlanKey}
      accessAlreadyActive={signedIn && !hasSubscription && account.canExportClean}
      hasSubscription={hasSubscription}
      limitsNote={limitsNote}
    />
  );
}
