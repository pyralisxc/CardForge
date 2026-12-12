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
  const special = account.authorities.owner || account.authorities.contributor;
  const hasSubscription = signedIn && !special && account.hasStripeCustomer && account.paidPlan !== null;
  const currentPlanKey: McpUsagePlanKey | undefined = !signedIn || special
    ? undefined
    : account.paidPlan === 'designer' ? 'designer' : account.canExportClean ? 'creator' : 'free';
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
