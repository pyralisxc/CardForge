import Link from 'next/link';
import { Check } from 'lucide-react';

import type { McpAllowance, McpUsagePlanKey } from '@/features/mcp-usage/lib/mcpUsage';
import { PlanChoiceAction } from './PlanChoiceAction';
import { PlanAccessActiveButton } from './PlanAccessActiveButton';
import { getExportGateMessage } from '@/domain/entitlements';

const isBetaTargetLine = (feature: string): boolean =>
  /\bbeta\b.*\btarget\b|\btarget\b.*\bbeta\b|CardForge-operated/i.test(feature);

const formatStorage = (bytes: number): string => {
  const gib = bytes / (1024 * 1024 * 1024);
  if (gib >= 1) return `${Number.isInteger(gib) ? gib : gib.toFixed(1)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
};

/** Plain-language capacity lines built from the plan's numbers, for the "More about" details. */
const describePlanCapacity = (plan: Pick<McpAllowance, 'planKey' | 'monthlyActionLimit' | 'onlineStorageLimitBytes' | 'draftRetentionHours'>): string[] => {
  if (plan.planKey === 'enterprise') {
    return ['Actions from ChatGPT or Claude, online storage and how long drafts stay open are set up for your team.'];
  }
  return [
    `About ${plan.monthlyActionLimit.toLocaleString('en-US')} actions a month from ChatGPT or Claude`,
    `${formatStorage(plan.onlineStorageLimitBytes)} of private online storage`,
    `Drafts made from ChatGPT or Claude stay open for ${plan.draftRetentionHours} hours after you last use them`,
  ];
};

const defaultPlanHref = (planKey: McpUsagePlanKey): string => {
  if (planKey === 'free') return '/account';
  if (planKey === 'creator') return '/sign-up?redirect_url=%2Faccount%3Fintent%3Dcreator%23account-and-billing';
  if (planKey === 'designer') return '/sign-up?redirect_url=%2Faccount%3Fintent%3Ddesigner%23account-and-billing';
  return '/contact?kind=business';
};

/** Shown wherever public site copy is unavailable, such as inside the account area. */
export const DEFAULT_PLAN_LIMITS_NOTE = "During the beta, the ChatGPT and Claude action and online storage figures in each plan's details are guides, not hard limits. You are never charged extra for going over them.";

/** Public pages pass Owner-edited copy and its site-content slug so the Owner editor can target it. */
export interface PlanLimitsNote {
  text: string;
  siteContentSlug?: string;
}

export function PlanChoiceGrid({
  plans,
  currentPlanKey,
  creatorHref,
  designerHref,
  accessAlreadyActive = false,
  hasSubscription = false,
  featuredPlanKey = 'creator',
  limitsNote,
}: {
  plans: McpAllowance[];
  currentPlanKey?: McpUsagePlanKey;
  creatorHref?: string;
  designerHref?: string;
  /** Signed-in account already has paid-equivalent access (owner, contributor, or comp) and has nothing to purchase. */
  accessAlreadyActive?: boolean;
  /** Signed-in account pays for a plan: other paid cards offer Upgrade or Switch instead of a new checkout. */
  hasSubscription?: boolean;
  featuredPlanKey?: McpUsagePlanKey;
  limitsNote?: PlanLimitsNote;
}) {
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {plans.filter((plan) => plan.isVisible).map((plan) => {
        const isCurrent = currentPlanKey === plan.planKey;
        const href = plan.planKey === 'creator' && creatorHref
          ? creatorHref
          : plan.planKey === 'designer' && designerHref
            ? designerHref
            : defaultPlanHref(plan.planKey);
        const isFeatured = plan.planKey === featuredPlanKey;
        const checkoutPriceUnavailable = plan.priceAuthority === 'stripe' && plan.priceAvailable === false;
        const summary = plan.featureSummary.split('\n').map((feature) => feature.trim()).filter(Boolean);
        // Older plan rows describe capacity as "current beta ... target" lines. Those
        // figures are shown below in plain words from the plan's own numbers instead.
        const features = [
          ...summary.filter((feature) => !isBetaTargetLine(feature)),
          ...(plan.planKey === 'free' ? [getExportGateMessage('free')! ] : []),
        ];
        const capacity = describePlanCapacity(plan);
        return (
          <article key={plan.planKey} className={`flex min-h-full flex-col border bg-[var(--cf-surface)] p-4 sm:p-5 ${isFeatured ? 'border-[var(--cf-accent)]' : 'border-[var(--cf-border)]'}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="font-serif text-2xl font-semibold text-[var(--cf-text-strong)]">{plan.displayName}</h3>
              {isCurrent ? <span className="border border-[var(--cf-success-border)] px-2 py-1 text-[10px] uppercase tracking-[0.12em] text-[var(--cf-success)]">Current</span> : null}
            </div>
            <div className="mt-5 min-h-[4.5rem] border-b border-[var(--cf-border-subtle)] pb-5">
              <p className="font-serif text-4xl font-semibold leading-none text-[var(--cf-text-strong)]">{plan.priceLabel}</p>
              <p className="mt-2 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--cf-text-subtle)]">{plan.priceNote}</p>
            </div>
            <ul className="mt-4 space-y-2 text-sm text-[var(--cf-text-muted)]">
              {features.map((feature) => (
                <li key={feature} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--cf-accent)]" aria-hidden="true" /><span>{feature}</span></li>
              ))}
            </ul>
            <details className="mt-4 text-sm leading-6 text-[var(--cf-text-muted)]">
              <summary className="cursor-pointer font-semibold text-[var(--cf-text-strong)]">More about {plan.displayName}</summary>
              <p className="mt-2">{plan.description}</p>
              <ul className="mt-2 list-disc space-y-1 pl-5">{capacity.map((line) => <li key={line}>{line}</li>)}</ul>
            </details>
            <div className="mt-auto pt-5">
              {isCurrent ? (
                <span className="inline-flex min-h-11 w-full items-center justify-center border border-[var(--cf-success-border)] px-4 font-semibold text-[var(--cf-success)]">Your current plan</span>
              ) : accessAlreadyActive && (plan.planKey === 'creator' || plan.planKey === 'designer') ? (
                <PlanAccessActiveButton planName={plan.displayName} />
              ) : checkoutPriceUnavailable ? (
                <span className="inline-flex min-h-11 w-full items-center justify-center border border-[var(--cf-border)] px-4 text-center font-semibold text-[var(--cf-text-subtle)]">Checkout price unavailable</span>
              ) : hasSubscription && (plan.planKey === 'creator' || plan.planKey === 'designer') ? (
                <Link href={`/account?section=profile&utility=billing&switch=${plan.planKey}#account-and-billing`} prefetch={false} className="inline-flex min-h-11 w-full items-center justify-center border border-[var(--cf-accent-strong)] bg-[var(--cf-accent-strong)] px-4 text-center font-bold text-[var(--cf-accent-contrast)] transition-colors hover:brightness-110">{plan.planKey === 'designer' ? 'Upgrade to Designer' : 'Switch to Creator'}</Link>
              ) : plan.planKey === 'creator' || plan.planKey === 'designer' ? (
                <PlanChoiceAction offering={plan.planKey === 'designer' ? 'designer_pass' : 'creator_pass'} fallbackHref={href} label={plan.ctaLabel} className={`inline-flex min-h-11 w-full items-center justify-center border px-4 text-center font-bold transition-colors ${isFeatured ? 'border-[var(--cf-accent-strong)] bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:brightness-110' : 'border-[var(--cf-accent)] text-[var(--cf-accent-text)] hover:bg-[var(--cf-surface-hover)]'}`} />
              ) : (
                <Link href={href} prefetch={false} className={`inline-flex min-h-11 w-full items-center justify-center border px-4 text-center font-bold transition-colors ${isFeatured ? 'border-[var(--cf-accent-strong)] bg-[var(--cf-accent-strong)] text-[var(--cf-accent-contrast)] hover:brightness-110' : 'border-[var(--cf-accent)] text-[var(--cf-accent-text)] hover:bg-[var(--cf-surface-hover)]'}`}>{plan.ctaLabel}</Link>
              )}
              {plan.planKey === 'designer' ? (
                <p className="mt-3 text-center text-xs leading-5 text-[var(--cf-text-muted)]">
                  Want to contribute? <Link href="/contributors#contributor-request" prefetch={false} className="font-semibold text-[var(--cf-accent-text)] underline underline-offset-2">Request access</Link>
                </p>
              ) : null}
            </div>
          </article>
        );
      })}
      </div>
      <p data-site-content-slug={limitsNote?.siteContentSlug} className="mt-3 text-xs leading-5 text-[var(--cf-text-subtle)]">
        {limitsNote?.text ?? DEFAULT_PLAN_LIMITS_NOTE}
      </p>
    </>
  );
}
