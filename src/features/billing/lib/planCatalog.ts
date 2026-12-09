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
