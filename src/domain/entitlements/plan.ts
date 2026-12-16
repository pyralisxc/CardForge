/**
 * One plan per account, read at request time from three independent sources.
 *
 * - Stripe: the subscription the billing sync wrote (cardforgePaidPlan with its
 *   subscription binding). Only Stripe sync writes these fields.
 * - Owner grant: cardforgeOwnerCommercialPlan with an optional end date
 *   (cardforgeOwnerGrantEndsAt). Only Owner > People writes these fields.
 * - Role: the Owner, or a Contributor whose profile is active, has Designer.
 *   The role plan is never stored; it ends the moment the role does.
 *
 * The account's plan is the strongest of the three. Nothing stores the result.
 */
export type Plan = 'free' | 'creator' | 'designer';
export type PaidPlan = Exclude<Plan, 'free'>;
export type PlanSource = 'stripe' | 'grant' | 'role' | 'local' | 'none';
export type RoleTag = 'owner' | 'contributor' | null;

type Metadata = Record<string, unknown> | undefined;

/**
 * Which shared-library rows an account can see. Derived from the plan and
 * role at read time, never stored.
 */
export type LibraryAccess = 'free' | 'paid' | 'contributor';

export const PLAN_LABELS: Record<Plan, string> = {
  free: 'Free',
  creator: 'Creator Pass',
  designer: 'Designer Pass',
};

const PLAN_RANK: Record<Plan, number> = { free: 0, creator: 1, designer: 2 };

export const isPlan = (value: unknown): value is Plan =>
  value === 'free' || value === 'creator' || value === 'designer';

export const isPaidPlan = (value: unknown): value is PaidPlan =>
  value === 'creator' || value === 'designer';

export const strongestPlan = (left: Plan, right: Plan): Plan =>
  PLAN_RANK[right] > PLAN_RANK[left] ? right : left;

const toDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const toNow = (now?: Date | string): Date => {
  const current = now instanceof Date ? now : now ? new Date(now) : new Date();
  return Number.isNaN(current.getTime()) ? new Date() : current;
};

const hasText = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0;

/**
 * The Stripe plan counts while a subscription is bound and any past_due grace
 * has not ended. A grace end passes without waiting for another webhook.
 */
export const readStripePlan = (metadata: Metadata, now?: Date | string): Plan => {
  const plan = metadata?.cardforgePaidPlan;
  if (!isPaidPlan(plan) || !hasText(metadata?.cardforgeStripeSubscriptionId)) return 'free';
  const graceEndsAt = toDate(metadata?.cardforgeStripeGraceEndsAt);
  if (graceEndsAt && graceEndsAt.getTime() <= toNow(now).getTime()) return 'free';
  return plan;
};

/**
 * The last paid day of a Stripe subscription that will not renew, or null while
 * it renews. Only the Stripe sync writes it.
 */
export const readStripePaidThrough = (metadata: Metadata): string | null => {
  if (metadata?.cardforgeStripeEndsAtPeriodEnd !== true) return null;
  const paidThrough = toDate(metadata?.cardforgeStripePaidThroughAt);
  return paidThrough ? paidThrough.toISOString() : null;
};

export interface OwnerGrant {
  plan: Plan;
  /** The grant's own end date, or null for a grant without one. */
  endsAt: string | null;
}

/** An Owner grant counts until its end date. An ended grant reads as Free. */
export const readOwnerGrant = (metadata: Metadata, now?: Date | string): OwnerGrant => {
  const plan = metadata?.cardforgeOwnerCommercialPlan;
  if (!isPaidPlan(plan)) return { plan: 'free', endsAt: null };
  const endsAt = toDate(metadata?.cardforgeOwnerGrantEndsAt);
  if (endsAt && endsAt.getTime() <= toNow(now).getTime()) return { plan: 'free', endsAt: null };
  return { plan, endsAt: endsAt ? endsAt.toISOString() : null };
};

export interface ResolvedPlan {
  plan: Plan;
  source: PlanSource;
  /** The plan's own end: a grant's end date, or the paid-through date of a Stripe plan that will not renew. */
  endsAt: string | null;
  stripePlan: Plan;
  grantPlan: Plan;
  rolePlan: Plan;
}

/**
 * Strongest of the three sources. On a tie Stripe names the source, then the
 * grant, then the role, so a payer always sees their subscription.
 */
export const resolvePlan = ({ stripePlan, stripeEndsAt = null, grant, rolePlan }: {
  stripePlan: Plan;
  /** Paid-through date of a Stripe plan that will not renew. */
  stripeEndsAt?: string | null;
  grant: OwnerGrant;
  rolePlan: Plan;
}): ResolvedPlan => {
  const candidates: { plan: Plan; source: PlanSource; endsAt: string | null }[] = [
    { plan: stripePlan, source: 'stripe', endsAt: stripePlan === 'free' ? null : stripeEndsAt },
    { plan: grant.plan, source: 'grant', endsAt: grant.endsAt },
    { plan: rolePlan, source: 'role', endsAt: null },
  ];
  const best = candidates.reduce((current, candidate) => (
    PLAN_RANK[candidate.plan] > PLAN_RANK[current.plan] ? candidate : current
  ));
  return {
    plan: best.plan,
    source: best.plan === 'free' ? 'none' : best.source,
    endsAt: best.plan === 'free' ? null : best.endsAt,
    stripePlan,
    grantPlan: grant.plan,
    rolePlan,
  };
};

/** The Owner and an active Contributor hold Designer through their role. */
export const readRolePlan = (role: RoleTag): Plan => (role ? 'designer' : 'free');

/** "Creator Pass, through March 3" for a plan with an end date, else the plan name. */
export const formatPlanLabel = (plan: Plan, endsAt: string | null = null): string => {
  if (plan === 'free' || !endsAt) return PLAN_LABELS[plan];
  const date = new Date(endsAt);
  if (Number.isNaN(date.getTime())) return PLAN_LABELS[plan];
  return `${PLAN_LABELS[plan]}, through ${date.toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })}`;
};
