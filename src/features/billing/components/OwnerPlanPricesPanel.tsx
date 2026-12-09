"use client";

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import type { PlanAdminSnapshot } from '@/features/billing/lib/planCatalog';
import { readApiErrorMessage } from '@/infrastructure/http/clientResponses';

const PLAN_LABELS = { creator: 'Creator', designer: 'Designer' } as const;

const formatPrice = (price: PlanAdminSnapshot['catalog'][number]): string => {
  const amount = price.amountCents === null
    ? 'custom'
    : new Intl.NumberFormat(undefined, { style: 'currency', currency: price.currency.toUpperCase() }).format(price.amountCents / 100);
  const every = price.intervalCount > 1 ? `every ${price.intervalCount} ${price.interval}s` : `per ${price.interval}`;
  return `${amount} ${every}`;
};

export function OwnerPlanPricesPanel() {
  const { toast } = useToast();
  const [snapshot, setSnapshot] = useState<PlanAdminSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch('/api/owner/billing/plans', { cache: 'no-store' });
      if (!response.ok) throw new Error(await readApiErrorMessage(response, 'Unable to load plan prices.'));
      setSnapshot(await response.json() as PlanAdminSnapshot);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load plan prices.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const send = async (method: 'PUT' | 'DELETE', planKey: string, priceId?: string) => {
    setSaving(planKey);
    try {
      const response = await fetch('/api/owner/billing/plans', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planKey, ...(priceId ? { priceId } : {}) }),
      });
      if (!response.ok) throw new Error(await readApiErrorMessage(response, 'Unable to save the plan price.'));
      toast({ title: method === 'PUT' ? 'Plan price linked' : 'Plan price link removed' });
      setDrafts((current) => ({ ...current, [planKey]: '' }));
      await load();
    } catch (sendError) {
      toast({ variant: 'destructive', title: 'Plan price not saved', description: sendError instanceof Error ? sendError.message : undefined });
    } finally {
      setSaving(null);
    }
  };

  if (error) return <p className="text-sm text-[var(--cf-text-subtle)]" role="alert">{error}</p>;
  if (!snapshot) return <p className="text-sm text-[var(--cf-text-subtle)]">Loading Stripe prices…</p>;
  const byId = new Map(snapshot.catalog.map((price) => [price.priceId, price]));

  return (
    <section className="space-y-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface-inset)] p-4" aria-label="Stripe prices for plans">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[var(--cf-accent-text)]">Stripe prices for each plan</h3>
          <p className="text-xs text-[var(--cf-text-subtle)]">Choose which Stripe price each paid plan sells. People already subscribed keep their plan if you change it.</p>
        </div>
        <span className="border border-[var(--cf-border-subtle)] px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.16em]">
          {snapshot.mode === 'live' ? 'Live mode' : snapshot.mode === 'test' ? 'Test mode' : 'Mode unknown'}
        </span>
      </div>

      {snapshot.catalogError ? <p className="text-xs" role="status">{snapshot.catalogError}</p> : null}
      {snapshot.health.map((issue) => (
        <p key={issue.message} className="text-xs" role={issue.severity === 'error' ? 'alert' : 'status'}>
          {issue.severity === 'error' ? 'Needs attention: ' : 'Heads up: '}{issue.message}
        </p>
      ))}

      <div className="grid gap-3 md:grid-cols-2">
        {snapshot.plans.map((plan) => {
          const current = plan.priceId ? byId.get(plan.priceId) : undefined;
          const draft = drafts[plan.planKey] ?? '';
          return (
            <div key={plan.planKey} className="space-y-2 border border-[var(--cf-border-subtle)] p-3">
              <p className="text-sm font-semibold">{PLAN_LABELS[plan.planKey]}</p>
              <p className="text-xs text-[var(--cf-text-subtle)]">
                {plan.priceId
                  ? `${current ? `${current.productName}, ${formatPrice(current)}` : plan.priceId} (${plan.source === 'link' ? 'linked here' : 'from server settings'})`
                  : 'No price yet'}
              </p>
              {plan.retiredPriceIds.length > 0 ? (
                <p className="text-xs text-[var(--cf-text-subtle)]">Earlier prices still recognised: {plan.retiredPriceIds.length}</p>
              ) : null}
              <label className="block text-xs" htmlFor={`plan-price-${plan.planKey}`}>Use this Stripe price</label>
              <select
                id={`plan-price-${plan.planKey}`}
                className="w-full border border-[var(--cf-border-subtle)] bg-transparent p-2 text-sm"
                value={draft}
                onChange={(event) => setDrafts((currentDrafts) => ({ ...currentDrafts, [plan.planKey]: event.target.value }))}
                disabled={snapshot.catalog.length === 0}
              >
                <option value="">Choose a price…</option>
                {snapshot.catalog.map((price) => (
                  <option key={price.priceId} value={price.priceId}>
                    {price.productName}, {formatPrice(price)}{price.lookupKey ? ` (${price.lookupKey})` : ''}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <Button size="sm" disabled={!draft || saving === plan.planKey} onClick={() => void send('PUT', plan.planKey, draft)}>
                  {saving === plan.planKey ? 'Saving…' : 'Use this price'}
                </Button>
                {plan.source === 'env' && plan.priceId && current ? (
                  <Button size="sm" variant="outline" disabled={saving === plan.planKey} onClick={() => void send('PUT', plan.planKey, plan.priceId!)}>
                    Save this price here
                  </Button>
                ) : null}
                {plan.source === 'link' ? (
                  <Button size="sm" variant="outline" disabled={saving === plan.planKey} onClick={() => void send('DELETE', plan.planKey)}>
                    Go back to server setting
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      <Button size="sm" variant="outline" onClick={() => void load()}>Refresh from Stripe</Button>
    </section>
  );
}
