import type { BillingPriceConfiguration } from './billingPurpose';

export type PaidPlanKey = 'creator' | 'designer';
export type StripeMode = 'test' | 'live';

export interface PlanPriceLink {
  planKey: PaidPlanKey;
  stripeMode: StripeMode;
  stripePriceId: string;
  isActive: boolean;
  sortOrder?: number;
}

export interface PlanPriceEnvironment {
  STRIPE_CREATOR_PASS_PRICE_ID?: string | null;
  STRIPE_DESIGNER_PASS_PRICE_ID?: string | null;
}

export interface ResolvedPlanPrices {
  /** Price new buyers use, per plan: the active link, else the env fallback. */
  current: Record<PaidPlanKey, string | null>;
  /** Every price that still counts as this plan (current, env, retired links). */
  accepted: Record<PaidPlanKey, string[]>;
  source: Record<PaidPlanKey, 'link' | 'env' | 'none'>;
}

/** Stripe keys name their mode: sk_/rk_ + test_ or live_. Unknown keys read as null. */
export const stripeModeFromSecretKey = (key: string | null | undefined): StripeMode | null => {
  if (!key) return null;
  if (/^(sk|rk)_test_/.test(key)) return 'test';
  if (/^(sk|rk)_live_/.test(key)) return 'live';
  return null;
};

const clean = (value: string | null | undefined): string | null => value?.trim() || null;

export const resolvePlanPrices = ({
  links,
  env,
  mode,
}: {
  links: readonly PlanPriceLink[];
  env: PlanPriceEnvironment;
  mode: StripeMode | null;
}): ResolvedPlanPrices => {
  const envPrice: Record<PaidPlanKey, string | null> = {
    creator: clean(env.STRIPE_CREATOR_PASS_PRICE_ID),
    designer: clean(env.STRIPE_DESIGNER_PASS_PRICE_ID),
  };
  const result: ResolvedPlanPrices = {
    current: { creator: null, designer: null },
    accepted: { creator: [], designer: [] },
    source: { creator: 'none', designer: 'none' },
  };
  for (const plan of ['creator', 'designer'] as const) {
    const modeLinks = mode ? links.filter((link) => link.planKey === plan && link.stripeMode === mode) : [];
    const active = modeLinks.find((link) => link.isActive)?.stripePriceId ?? null;
    const current = active ?? envPrice[plan];
    result.current[plan] = current;
    result.source[plan] = active ? 'link' : envPrice[plan] ? 'env' : 'none';
    result.accepted[plan] = [...new Set([
      ...(current ? [current] : []),
      ...(envPrice[plan] ? [envPrice[plan]!] : []),
      ...modeLinks.map((link) => link.stripePriceId),
    ])];
  }
  return result;
};

/** Shape the existing classifier expects, so callers can swap env for the catalog. */
export const toBillingPriceConfiguration = (
  resolved: ResolvedPlanPrices,
): Pick<BillingPriceConfiguration, 'creatorPassPriceId' | 'designerPassPriceId'> => ({
  creatorPassPriceId: resolved.current.creator,
  designerPassPriceId: resolved.current.designer,
});

/** Which plan a Stripe price belongs to, counting retired links. Null when unknown or ambiguous. */
export const planForPriceId = (resolved: ResolvedPlanPrices, priceId: string): PaidPlanKey | null => {
  const hits = (['creator', 'designer'] as const).filter((plan) => resolved.accepted[plan].includes(priceId));
  return hits.length === 1 ? hits[0] : null;
};

export interface CatalogPrice {
  priceId: string;
  productId: string;
  productName: string;
  productActive: boolean;
  amountCents: number | null;
  currency: string;
  interval: string;
  intervalCount: number;
  lookupKey: string | null;
  nickname: string | null;
}

export type PlanHealthSeverity = 'error' | 'warning';
export interface PlanHealthIssue {
  planKey: PaidPlanKey | null;
  severity: PlanHealthSeverity;
  message: string;
}

/** Owner-facing problems with the current plan-to-price links. Pure so it is easy to test. */
export const buildPlanHealth = ({
  resolved,
  catalog,
  catalogLoaded,
}: {
  resolved: ResolvedPlanPrices;
  catalog: readonly CatalogPrice[];
  catalogLoaded: boolean;
}): PlanHealthIssue[] => {
  const issues: PlanHealthIssue[] = [];
  const byId = new Map(catalog.map((price) => [price.priceId, price]));
  for (const plan of ['creator', 'designer'] as const) {
    const label = plan === 'creator' ? 'Creator' : 'Designer';
    const priceId = resolved.current[plan];
    if (!priceId) {
      issues.push({ planKey: plan, severity: 'error', message: `${label} has no price, so nobody can buy it.` });
      continue;
    }
    if (!catalogLoaded) continue;
    const price = byId.get(priceId);
    if (!price) {
      issues.push({ planKey: plan, severity: 'error', message: `${label}'s price is not an active recurring price in this Stripe mode. New checkouts will fail.` });
    } else if (!price.productActive) {
      issues.push({ planKey: plan, severity: 'warning', message: `${label}'s Stripe product is archived.` });
    }
  }
  if (resolved.current.creator && resolved.current.creator === resolved.current.designer) {
    issues.push({ planKey: null, severity: 'error', message: 'Creator and Designer use the same price. Choose different prices.' });
  }
  const creator = resolved.current.creator ? byId.get(resolved.current.creator) : undefined;
  const designer = resolved.current.designer ? byId.get(resolved.current.designer) : undefined;
  if (creator && designer && creator.currency !== designer.currency) {
    issues.push({ planKey: null, severity: 'warning', message: 'Creator and Designer prices use different currencies.' });
  }
  return issues;
};

/** Shape returned by the owner plan price API and shown in the owner panel. */
export interface PlanAdminSnapshot {
  mode: StripeMode | null;
  plans: Array<{
    planKey: PaidPlanKey;
    priceId: string | null;
    source: 'link' | 'env' | 'none';
    retiredPriceIds: string[];
  }>;
  catalog: CatalogPrice[];
  catalogError: string | null;
  health: PlanHealthIssue[];
}

