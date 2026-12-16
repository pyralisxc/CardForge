"use client";

import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import type { AccountEntitlement } from '@/features/account/lib/accountEntitlement';
import {
  buildAccountPlanManagementProjection,
  type AccountEntitlementState,
  type BillingPlatformState,
} from '@/features/account/lib/accountPlanManagement';
import type { McpAllowance } from '@/features/mcp-usage/client/plans';
import { AccountCheckoutStatusNotice, AccountPlanManagementPanel } from './AccountPlanManagementPanel';

interface PlatformStatusPayload {
  billing: {
    designerPassConfigured: boolean;
    productAccessConfigured: boolean;
  };
}

/** Waits between plan confirmations after checkout: about two minutes in all. */
const PLAN_CONFIRM_DELAYS_MS = [1500, 2500, 4000, 6000, 9000, 13000, 20000, 30000, 35000] as const;

type PlanConfirmState = 'confirmed' | 'none' | 'pending' | 'unavailable';

const readReturnedCheckoutSessionId = (): string | null => {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('checkout_session');
  return value && value.startsWith('cs_') ? value : null;
};

const confirmPlanAccess = async (): Promise<PlanConfirmState> => {
  try {
    const response = await fetch('/api/billing/confirm-access', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ checkoutSessionId: readReturnedCheckoutSessionId() }),
    });
    if (!response.ok) return 'unavailable';
    const body = await response.json() as { state?: unknown };
    return body.state === 'confirmed' || body.state === 'none' || body.state === 'pending' ? body.state : 'unavailable';
  } catch {
    return 'unavailable';
  }
};

type BillingEntitlement = Pick<AccountEntitlement,
  | 'authConfigured'
  | 'canExportClean'
  | 'capabilities'
  | 'hasStripeCustomer'
  | 'stripePaidThrough'
  | 'isSignedIn'
  | 'plan'
  | 'planSource'
  | 'planSources'
  | 'role'
>;

export function AccountPlanBillingUtility({
  checkoutStatus = null,
  effectiveSignedIn,
  entitlement,
  entitlementState,
  initialPlanIntent = null,
  onRetryEntitlement,
  planLabel,
  plans,
}: {
  checkoutStatus?: 'cancelled' | 'success' | null;
  effectiveSignedIn?: boolean;
  entitlement: BillingEntitlement;
  entitlementState: AccountEntitlementState;
  initialPlanIntent?: 'creator' | 'designer' | null;
  onRetryEntitlement?: () => void;
  planLabel: string;
  plans: McpAllowance[];
}) {
  const [platformStatus, setPlatformStatus] = useState<PlatformStatusPayload | null>(null);
  const [platformState, setPlatformState] = useState<BillingPlatformState>('loading');
  const signedIn = effectiveSignedIn ?? entitlement.isSignedIn;

  // Stripe confirms payment to CardForge a moment after checkout returns, and
  // that update can wait on another one for the same account. Until the plan
  // shows, present it as being confirmed (never as Free), ask the server to
  // project the account's current Stripe plan, and back off between attempts.
  const [noPlanFound, setNoPlanFound] = useState(false);
  const waitingForPlan = checkoutStatus === 'success' && !entitlement.canExportClean && !noPlanFound;
  const [confirmAttempt, setConfirmAttempt] = useState(0);
  const [confirmTimedOut, setConfirmTimedOut] = useState(false);
  const retryEntitlement = useRef(onRetryEntitlement);
  retryEntitlement.current = onRetryEntitlement;
  useEffect(() => {
    if (!waitingForPlan) return;
    let cancelled = false;
    let timer: number | undefined;
    setConfirmTimedOut(false);
    const run = async (attempt: number) => {
      const confirmed = await confirmPlanAccess();
      if (cancelled) return;
      retryEntitlement.current?.();
      // Stripe holds no plan for this account (an old or reused return link):
      // show the account as it is.
      if (confirmed === 'none') {
        setNoPlanFound(true);
        return;
      }
      if (attempt + 1 >= PLAN_CONFIRM_DELAYS_MS.length) {
        setConfirmTimedOut(true);
        return;
      }
      timer = window.setTimeout(() => { void run(attempt + 1); }, PLAN_CONFIRM_DELAYS_MS[attempt + 1]);
    };
    timer = window.setTimeout(() => { void run(0); }, PLAN_CONFIRM_DELAYS_MS[0]);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [waitingForPlan, confirmAttempt]);
  const confirmingPlan = waitingForPlan && !confirmTimedOut;

  useEffect(() => {
    if (!entitlement.authConfigured || entitlementState !== 'ready') return;
    let isMounted = true;
    setPlatformState('loading');
    void fetch('/api/billing/status', { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('Unable to load billing availability.');
        return response.json() as Promise<PlatformStatusPayload>;
      })
      .then((payload) => {
        if (!isMounted) return;
        setPlatformStatus(payload);
        setPlatformState('ready');
      })
      .catch(() => {
        if (!isMounted) return;
        setPlatformStatus(null);
        setPlatformState('unavailable');
      });
    return () => { isMounted = false; };
  }, [entitlement.authConfigured, entitlementState]);

  const projection = buildAccountPlanManagementProjection({
    authConfigured: entitlement.authConfigured,
    billingPlatformState: platformState,
    entitlementState,
    hasStripeCustomer: entitlement.hasStripeCustomer,
    isSignedIn: signedIn,
    plan: entitlement.plan,
    stripePlan: entitlement.planSources.stripe,
    stripePaidThrough: entitlement.stripePaidThrough,
    rolePlan: entitlement.planSources.role,
    role: entitlement.role,
    productAccessConfigured: Boolean(platformStatus?.billing.productAccessConfigured),
    designerPassConfigured: Boolean(platformStatus?.billing.designerPassConfigured),
  });

  if (projection.surfaceState !== 'ready') {
    const copy = projection.surfaceState === 'authentication-unconfigured'
      ? {
          title: 'Authentication setup is required',
          message: 'CardForge cannot open account billing until the Clerk account boundary is configured.',
        }
      : projection.surfaceState === 'unavailable'
        ? {
            title: 'Account access is unavailable',
            message: 'Billing actions are withheld until CardForge can verify this account. This state has not been relabeled as Free.',
          }
        : {
            title: 'Checking account access',
            message: 'CardForge is verifying the account before presenting plan or billing actions.',
          };
    return (
      <>
        <AccountCheckoutStatusNotice accessActive={entitlement.canExportClean} checkoutStatus={checkoutStatus} planLabel={planLabel} />
        <div role="status" className="border-y border-[var(--cf-border-strong)] px-1 py-5">
          <h3 className="font-serif text-xl text-[var(--cf-text-strong)]">{copy.title}</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--cf-text-muted)]">{copy.message}</p>
          {projection.surfaceState === 'unavailable' && onRetryEntitlement ? (
            <Button type="button" variant="outline" className="mt-4" onClick={onRetryEntitlement}>Retry account access</Button>
          ) : null}
        </div>
      </>
    );
  }

  const downloadLabel = entitlement.canExportClean
    ? 'Watermark-free downloads'
    : 'Free exports include the CardForge watermark';

  return (
    <>
      {platformState === 'unavailable' ? (
        <div role="status" className="mb-4 border border-[var(--cf-warning-border)] bg-[var(--cf-surface-raised)] px-4 py-3 text-sm leading-6 text-[var(--cf-warning)]">
          Stripe checkout availability could not be verified. Existing Stripe billing access remains available when connected; new checkout actions are withheld for now.
        </div>
      ) : null}
      {waitingForPlan && confirmTimedOut ? (
        <div role="status" className="mb-4 border border-[var(--cf-warning-border)] bg-[var(--cf-surface-raised)] px-4 py-3 text-sm leading-6 text-[var(--cf-warning)]">
          <p>CardForge has not confirmed your new plan yet. Your payment is safe with Stripe and you will not be charged twice. Do not start another checkout.</p>
          <Button type="button" variant="outline" className="mt-2" onClick={() => setConfirmAttempt((attempt) => attempt + 1)}>Check again</Button>
        </div>
      ) : null}
      <AccountPlanManagementPanel
        authConfigured={entitlement.authConfigured}
        canExportClean={entitlement.canExportClean}
        canManageBilling={projection.canManageBilling}
        canSwitchPlan={projection.canSwitchPlan}
        canKeepPlan={projection.canKeepPlan}
        stripePaidThrough={entitlement.stripePaidThrough}
        planNote={projection.planNote}
        checkoutStatus={checkoutStatus}
        confirmingPlan={waitingForPlan}
        currentPlanKey={waitingForPlan ? undefined : projection.currentPlanKey}
        downloadLabel={downloadLabel}
        effectiveSignedIn={signedIn}
        initialPlanIntent={initialPlanIntent}
        onPlanChanged={onRetryEntitlement}
        planLabel={confirmingPlan ? 'Confirming your plan' : planLabel}
        plans={plans}
        showCheckout={projection.showCheckout && !waitingForPlan}
        showDesignerCheckout={projection.showDesignerCheckout && !waitingForPlan}
      />
    </>
  );
}
