"use client";

import Link from 'next/link';
import { CheckCircle2, CreditCard } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { markSignUpIntent } from '@/features/analytics/client/tracking';
import { AccountBillingActions, PlanSwitchPanel } from '@/features/billing/client/account';
import { AccountMcpUsageSection } from '@/features/mcp-usage/client/account';
import { PlanChoiceGrid, type McpAllowance, type McpUsagePlanKey } from '@/features/mcp-usage/client/plans';
import { createAuthRouteHref } from '@/infrastructure/auth/clerk';

export function AccountCheckoutStatusNotice({
  accessActive = false,
  checkoutStatus,
  planLabel,
}: {
  accessActive?: boolean;
  checkoutStatus: 'cancelled' | 'success' | null;
  planLabel?: string;
}) {
  if (!checkoutStatus) return null;
  const success = checkoutStatus === 'success';
  return (
    <div role="status" className={`mb-4 border px-4 py-3 text-sm leading-6 ${success ? 'border-[var(--cf-success-border)] bg-[var(--cf-surface-raised)] text-[var(--cf-success)]' : 'border-[var(--cf-warning-border)] bg-[var(--cf-surface-raised)] text-[var(--cf-warning)]'}`}>
      {success ? (
        accessActive ? (
          <>
            <p className="font-semibold">You&apos;re on {planLabel ?? 'your new plan'}.</p>
            <p>Every download is now watermark-free. Stripe emails your receipt, and you can change or cancel any time from this page.</p>
            <Link href="/account" prefetch={false} className="mt-1 inline-block font-semibold underline">Back to your Desk</Link>
          </>
        ) : (
          <>
            <p className="font-semibold">Payment received. Thank you.</p>
            <p>CardForge is switching your plan on now. This usually takes a few seconds, and this page updates by itself.</p>
          </>
        )
      ) : (
        <p>No problem. Nothing was charged and your plan has not changed. Choose a plan whenever you are ready.</p>
      )}
    </div>
  );
}

const formatPaidThrough = (value: string | null): string | null => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

export function AccountPlanManagementPanel({
  authConfigured,
  canExportClean,
  canKeepPlan = false,
  canManageBilling,
  canSwitchPlan = false,
  checkoutStatus,
  confirmingPlan = false,
  currentPlanKey,
  downloadLabel,
  effectiveSignedIn,
  initialPlanIntent,
  onPlanChanged,
  planLabel,
  planNote = null,
  plans,
  showCheckout,
  showDesignerCheckout,
  stripePaidThrough = null,
}: {
  authConfigured: boolean;
  canExportClean: boolean;
  /** The Stripe plan will not renew; Stripe's own page can resume it. */
  canKeepPlan?: boolean;
  canManageBilling: boolean;
  canSwitchPlan?: boolean;
  checkoutStatus: 'cancelled' | 'success' | null;
  /** Checkout returned paid but the plan is not on the account yet: never present it as Free. */
  confirmingPlan?: boolean;
  currentPlanKey?: McpUsagePlanKey;
  downloadLabel: string;
  effectiveSignedIn: boolean;
  initialPlanIntent: 'creator' | 'designer' | null;
  onPlanChanged?: () => void;
  planLabel: string;
  planNote?: string | null;
  plans: McpAllowance[];
  showCheckout: boolean;
  showDesignerCheckout: boolean;
  stripePaidThrough?: string | null;
}) {
  const paidThroughLabel = formatPaidThrough(stripePaidThrough);
  const intendedPlanLabel = initialPlanIntent === 'designer'
    ? plans.find((plan) => plan.planKey === 'designer')?.displayName ?? 'Designer Pass'
    : initialPlanIntent === 'creator'
      ? plans.find((plan) => plan.planKey === 'creator')?.displayName ?? 'Creator Pass'
      : null;
  const accountSignUpReturnPath = initialPlanIntent
    ? `/account?section=profile&utility=billing&intent=${initialPlanIntent}#account-and-billing`
    : '/account?section=profile&utility=billing#account-and-billing';
  const creatorHref = effectiveSignedIn
    ? '#account-actions'
    : createAuthRouteHref('/sign-up', '/account?section=profile&utility=billing&intent=creator#account-and-billing');
  const designerHref = effectiveSignedIn
    ? '#account-actions'
    : createAuthRouteHref('/sign-up', '/account?section=profile&utility=billing&intent=designer#account-and-billing');

  return (
    <>
      <AccountCheckoutStatusNotice accessActive={canExportClean} checkoutStatus={checkoutStatus} planLabel={planLabel} />

      <div className="border-y border-[var(--cf-border-strong)] py-4 md:py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[var(--cf-accent-strong)]">
              <CreditCard className="h-4 w-4" />
              <span className="text-xs font-semibold uppercase tracking-[0.15em]">Current access</span>
            </div>
            <h3 className="mt-3 font-serif text-2xl text-[var(--cf-text-strong)]">{planLabel}</h3>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--cf-text-muted)]">
              {confirmingPlan
                ? 'Stripe has your payment. CardForge is adding your plan to this account and this page updates by itself. You will not be charged again.'
                : canKeepPlan
                ? `Your plan is set to end${paidThroughLabel ? ` on ${paidThroughLabel}` : ''} and you keep it until then. Choose Keep my plan to renew it on a secure Stripe page, where you can also update your card and see invoices.`
                : canManageBilling
                ? 'Your plan renews monthly. Change plan, update your card, see invoices, or cancel from here. You will go to a secure Stripe page and come straight back to CardForge.'
                : canExportClean
                  ? 'Paid access is active for this account. Your plan capabilities and current beta capacity targets are shown below.'
                  : effectiveSignedIn
                    ? intendedPlanLabel
                      ? `You selected ${intendedPlanLabel}. Confirm the choice below, then continue through secure Stripe Checkout.`
                      : 'You are on Free. Compare Creator and Designer below before starting a subscription.'
                    : 'Free Studio access needs no account. Create one when you want to work with an agent, connected providers, or a paid plan.'}
            </p>
            {planNote && !confirmingPlan ? <p className="mt-2 text-sm leading-6 text-[var(--cf-text-strong)]">{planNote}</p> : null}
            {confirmingPlan ? null : <p className="mt-2 text-xs leading-5 text-[var(--cf-text-subtle)]">{downloadLabel}.</p>}
          </div>
          <div id="account-actions" className="scroll-mt-24">
            {intendedPlanLabel && !canExportClean ? (
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--cf-accent-strong)]">Selected: {intendedPlanLabel}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <AccountBillingActions
                authConfigured={authConfigured}
                canManageBilling={canManageBilling}
                effectiveSignedIn={effectiveSignedIn}
                checkoutLabel="Choose Creator"
                portalLabel={canKeepPlan ? 'Keep my plan' : undefined}
                showDesignerCheckout={showDesignerCheckout}
                showCheckout={showCheckout}
              />
              {!effectiveSignedIn && authConfigured ? (
                <>
                  <Button asChild size="lg" variant="outline" className="border-[var(--cf-accent)] bg-transparent text-[var(--cf-accent-text)] hover:bg-[var(--cf-surface-hover)] hover:text-[var(--cf-text-strong)]">
                    <Link href={createAuthRouteHref('/sign-in', accountSignUpReturnPath)} prefetch={false}>Sign in</Link>
                  </Button>
                  <Button asChild size="lg" className="bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:brightness-110" onClick={markSignUpIntent}>
                    <Link href={createAuthRouteHref('/sign-up', accountSignUpReturnPath)} prefetch={false}>Create account</Link>
                  </Button>
                </>
              ) : null}
              {effectiveSignedIn && !canManageBilling && !showCheckout && canExportClean ? (
                <div className="inline-flex min-h-11 items-center gap-2 border border-[var(--cf-success-border)] px-3 text-sm font-semibold text-[var(--cf-success)]">
                  <CheckCircle2 className="h-4 w-4" /> Access active
                </div>
              ) : null}
              <Button asChild size="lg" variant="ghost" className="text-[var(--cf-accent-text)] hover:bg-[var(--cf-surface-hover)] hover:text-[var(--cf-text-strong)]">
                <Link href="/plans" prefetch={false}>Open plans page</Link>
              </Button>
            </div>
          </div>
        </div>

        {canSwitchPlan && (currentPlanKey === 'creator' || currentPlanKey === 'designer') ? (
          <PlanSwitchPanel
            currentPlan={currentPlanKey}
            onPlanChanged={onPlanChanged}
            planNames={{
              creator: plans.find((plan) => plan.planKey === 'creator')?.displayName ?? 'Creator Pass',
              designer: plans.find((plan) => plan.planKey === 'designer')?.displayName ?? 'Designer Pass',
            }}
          />
        ) : null}

        <details className="group mt-5 border-t border-[var(--cf-border-subtle)] pt-1" open={Boolean(initialPlanIntent) && !canExportClean}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-left [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block text-sm font-semibold text-[var(--cf-text-strong)]">Compare available plans</span>
              <span className="mt-0.5 block text-xs text-[var(--cf-text-muted)]">Prices, Studio benefits, agent capacity, and private workspace retention</span>
            </span>
            <span className="text-lg text-[var(--cf-accent-strong)] transition-transform group-open:rotate-45" aria-hidden="true">+</span>
          </summary>
          <div className="pb-5 pt-2">
            <PlanChoiceGrid
              plans={plans}
              currentPlanKey={currentPlanKey}
              creatorHref={creatorHref}
              accessAlreadyActive={effectiveSignedIn && !canManageBilling && !showCheckout && canExportClean}
              designerHref={designerHref}
              featuredPlanKey={initialPlanIntent ?? 'creator'}
            />
          </div>
        </details>
      </div>

      {authConfigured && effectiveSignedIn ? (
        <details className="group border-b border-[var(--cf-border)]">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-left [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block text-sm font-semibold text-[var(--cf-text-strong)]">Agent usage</span>
              <span className="mt-0.5 block text-xs text-[var(--cf-text-muted)]">Review current assisted-action observations and plan capacity targets</span>
            </span>
            <span className="text-lg text-[var(--cf-accent-strong)] transition-transform group-open:rotate-45" aria-hidden="true">+</span>
          </summary>
          <div className="pb-4"><AccountMcpUsageSection /></div>
        </details>
      ) : null}
    </>
  );
}
