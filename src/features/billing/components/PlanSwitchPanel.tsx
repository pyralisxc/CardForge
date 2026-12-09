"use client";

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { ApiClientError, readApiError } from '@/infrastructure/http/clientResponses';

type Offering = 'creator_pass' | 'designer_pass';

interface PlanChangePreview {
  offering: Offering;
  currency: string;
  prorationDate: number;
  dueNow: number;
  creditOnNextInvoice: number;
  renewalAmount: number | null;
  renewsAt: number | null;
}

const money = (cents: number, currency: string) => new Intl.NumberFormat(undefined, { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);

const failureToast = (error: unknown) => ({
  title: error instanceof ApiClientError && error.kind === 'conflict' ? 'Plan not changed' : 'Plan change unavailable',
  description: error instanceof ApiClientError
    ? `${error.message}${error.nextAction ? ` Next step: ${error.nextAction}` : ''}`
    : 'CardForge could not reach your billing. You have not been charged. Try again in a moment.',
  variant: 'destructive' as const,
});

/**
 * Switch between Creator and Designer without leaving CardForge: preview the
 * prorated cost or credit, confirm, and see the new plan straight away.
 */
export function PlanSwitchPanel({
  currentPlan,
  onPlanChanged,
  planNames,
}: {
  currentPlan: 'creator' | 'designer';
  /** Display names from the plan catalog, so no plan name is hard-coded here. */
  planNames: Record<'creator' | 'designer', string>;
  onPlanChanged?: () => void;
}) {
  const { toast } = useToast();
  const target: Offering = currentPlan === 'creator' ? 'designer_pass' : 'creator_pass';
  const targetName = planNames[currentPlan === 'creator' ? 'designer' : 'creator'];
  const [preview, setPreview] = useState<PlanChangePreview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'confirm' | null>(null);

  const post = useCallback(async (payload: Record<string, unknown>) => {
    const response = await fetch('/api/billing/plan-change', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ offering: target, ...payload }),
    });
    if (!response.ok) throw await readApiError(response, 'Unable to change your plan.');
    return await response.json() as Record<string, unknown>;
  }, [target]);

  const loadPreview = useCallback(async () => {
    setBusy('preview');
    try {
      setPreview(await post({ confirm: false }) as unknown as PlanChangePreview);
    } catch (error) {
      toast(failureToast(error));
    } finally {
      setBusy(null);
    }
  }, [post, toast]);

  // Plans and Account links arrive with ?switch=<plan>; open the preview straight away.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('switch');
    if (requested === target.replace('_pass', '')) void loadPreview();
  }, [loadPreview, target]);

  const confirm = async () => {
    if (!preview) return;
    setBusy('confirm');
    try {
      await post({ confirm: true, prorationDate: preview.prorationDate });
      toast({ title: `You're now on ${targetName}`, description: 'Your plan is updated. Stripe emails the receipt.' });
      setPreview(null);
      const url = new URL(window.location.href);
      url.searchParams.delete('switch');
      window.history.replaceState(null, '', url.toString());
      onPlanChanged?.();
      // Keep checking briefly so the page shows the new plan even if access lags.
      [2000, 5000, 10000].forEach((delay) => window.setTimeout(() => onPlanChanged?.(), delay));
    } catch (error) {
      toast(failureToast(error));
    } finally {
      setBusy(null);
    }
  };

  const upgrade = target === 'designer_pass';
  const renews = preview?.renewsAt ? new Date(preview.renewsAt * 1000).toLocaleDateString(undefined, { dateStyle: 'long' }) : null;

  return (
    <div className="mt-4 max-w-xl border border-[var(--cf-border-strong)] bg-[var(--cf-surface-raised)] p-4">
      {preview ? (
        <div role="region" aria-label={`Confirm switch to ${targetName}`}>
          <p className="text-sm font-semibold text-[var(--cf-text-strong)]">{upgrade ? 'Upgrade' : 'Switch'} to {targetName}</p>
          <p className="mt-2 text-sm leading-6 text-[var(--cf-text-muted)]">
            {upgrade
              ? `You pay ${money(preview.dueNow, preview.currency)} today for the rest of this billing period. `
              : preview.creditOnNextInvoice > 0
                ? `You get ${money(preview.creditOnNextInvoice, preview.currency)} off your next invoice for the unused time. `
                : 'Nothing is charged today. '}
            {preview.renewalAmount !== null ? `After that it is ${money(preview.renewalAmount, preview.currency)} a month${renews ? `, renewing ${renews}` : ''}.` : ''}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" disabled={busy !== null} onClick={() => void confirm()} className="bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:brightness-110">
              {busy === 'confirm' ? 'Switching...' : `Confirm ${upgrade ? 'upgrade' : 'switch'}`}
            </Button>
            <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => setPreview(null)}>Not now</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--cf-text-muted)]">{upgrade ? 'Want more? Upgrade to Designer Pass.' : 'Switch to Creator Pass any time.'}</p>
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void loadPreview()} className="border-[var(--cf-accent)] bg-transparent text-[var(--cf-accent-text)]">
            {busy === 'preview' ? 'Checking the cost...' : `${upgrade ? 'Upgrade to' : 'Switch to'} ${targetName}`}
          </Button>
        </div>
      )}
    </div>
  );
}
