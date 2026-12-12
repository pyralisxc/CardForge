import {
  getPastDueGraceEndsAt,
  normalizeSupportMonthlyAmountCents,
  normalizeSupportOneTimeAmountCents,
  shouldGrantAccessForStripeSubscriptionStatus,
  shouldRevokeAccessForStripeSubscriptionStatus,
  type CreatorSupportOffering,
  type SupportMonthlyAmountCents,
} from './billing';

export type BillingPurpose = 'product_access' | 'creator_support';
export type BillingOffering = 'creator_pass' | 'designer_pass' | CreatorSupportOffering;
export type ClassifiedBillingPurpose = BillingPurpose | 'unmatched';

export interface BillingPriceConfiguration {
  creatorPassPriceId?: string | null;
  designerPassPriceId?: string | null;
  /** Owner-linked and retired prices that still belong to each plan. */
  creatorPassAcceptedPriceIds?: readonly string[];
  designerPassAcceptedPriceIds?: readonly string[];
  supportCurrency?: string | null;
  supportMonthlyPriceIds?: Partial<Record<SupportMonthlyAmountCents, string | null>>;
}

export interface BillingPurposeClassification {
  accepted: boolean;
  purpose: ClassifiedBillingPurpose;
  offering: BillingOffering | null;
  reason: string | null;
}

export interface BillingSubscriptionSnapshot {
  id: string;
  status?: string | null;
  metadata?: Record<string, string | null> | null;
  items?: {
    data?: Array<{
      price?: { currency?: string | null; id?: string; unit_amount?: number | null } | null;
      current_period_start?: number | null;
    }>;
  };
}

export type ProductEntitlementResolution =
  /** graceEndsAt is set when the winning subscription is past_due and access is on a payment grace. */
  | { action: 'paid'; subscription: BillingSubscriptionSnapshot; graceEndsAt: string | null }
  | { action: 'free'; subscription: BillingSubscriptionSnapshot }
  | { action: 'unchanged'; subscription: null };

export const canBillingPurposeUpdateProductEntitlement = (
  purpose: ClassifiedBillingPurpose,
): purpose is 'product_access' => purpose === 'product_access';

const reject = (reason: string): BillingPurposeClassification => ({
  accepted: false,
  purpose: 'unmatched',
  offering: null,
  reason,
});

export const classifyBillingPurpose = ({
  metadata,
  mode,
  priceIds,
  amountCents,
  currency,
  prices,
}: {
  metadata?: Record<string, string | null> | null;
  mode: string | null;
  priceIds: string[];
  amountCents?: number | null;
  currency?: string | null;
  prices: BillingPriceConfiguration;
}): BillingPurposeClassification => {
  if (priceIds.length !== 1) return reject('Expected exactly one configured Stripe price.');

  const purpose = metadata?.billingPurpose;
  const offering = metadata?.billingOffering;
  const priceId = priceIds[0];

  if (
    purpose === 'product_access'
    && (offering === 'creator_pass' || offering === 'designer_pass')
    && mode === 'subscription'
  ) {
    const isCreator = priceId === prices.creatorPassPriceId
      || Boolean(prices.creatorPassAcceptedPriceIds?.includes(priceId));
    const isDesigner = priceId === prices.designerPassPriceId
      || Boolean(prices.designerPassAcceptedPriceIds?.includes(priceId));
    // A price claimed by both plans is ambiguous, so it never grants either.
    const priceOffering = isCreator === isDesigner ? null : isCreator ? 'creator_pass' : 'designer_pass';
    if (priceOffering) {
      return { accepted: true, purpose, offering: priceOffering, reason: null };
    }
  }

  if (
    purpose === 'creator_support'
    && offering === 'support_one_time'
    && mode === 'payment'
    && normalizeSupportOneTimeAmountCents(amountCents) !== null
    && currency?.toLowerCase() === prices.supportCurrency?.toLowerCase()
  ) {
    return { accepted: true, purpose, offering, reason: null };
  }

  const supportTierAmountCents = normalizeSupportMonthlyAmountCents(metadata?.supportTierAmountCents);
  if (
    purpose === 'creator_support'
    && offering === 'support_monthly'
    && mode === 'subscription'
    && supportTierAmountCents !== null
    && amountCents === supportTierAmountCents
    && currency?.toLowerCase() === prices.supportCurrency?.toLowerCase()
    && priceId === prices.supportMonthlyPriceIds?.[supportTierAmountCents]
  ) {
    return { accepted: true, purpose, offering, reason: null };
  }

  return reject('Billing metadata, mode, or price does not match server configuration.');
};

export const classifySubscriptionBillingPurpose = ({
  subscription,
  prices,
}: {
  subscription: {
    metadata?: Record<string, string | null> | null;
    items?: {
      data?: Array<{
        price?: { currency?: string | null; id?: string; unit_amount?: number | null } | null;
      }>;
    };
  };
  prices: BillingPriceConfiguration;
}): BillingPurposeClassification => classifyBillingPurpose({
  metadata: subscription.metadata,
  mode: 'subscription',
  priceIds: (subscription.items?.data ?? [])
    .map((item) => item.price?.id)
    .filter((priceId): priceId is string => Boolean(priceId)),
  amountCents: subscription.items?.data?.[0]?.price?.unit_amount,
  currency: subscription.items?.data?.[0]?.price?.currency,
  prices,
});

export const resolveCurrentProductEntitlement = ({
  current,
  customerSubscriptions,
  prices,
  now = new Date(),
}: {
  current: BillingSubscriptionSnapshot;
  customerSubscriptions: BillingSubscriptionSnapshot[];
  prices: BillingPriceConfiguration;
  now?: Date;
}): ProductEntitlementResolution => {
  const currentClassification = classifySubscriptionBillingPurpose({ subscription: current, prices });
  const clerkUserId = current.metadata?.clerkUserId ?? null;
  if (currentClassification.purpose !== 'product_access' || !clerkUserId) {
    return { action: 'unchanged', subscription: null };
  }
  // past_due keeps paid access only inside the explicit payment grace.
  const graceEndsAt = (candidate: BillingSubscriptionSnapshot): Date | null => getPastDueGraceEndsAt(candidate);
  const isInGrace = (candidate: BillingSubscriptionSnapshot): boolean => {
    const ends = graceEndsAt(candidate);
    return ends !== null && ends.getTime() > now.getTime();
  };
  // Resolve the account, not the arrival order of subscription events. Designer
  // wins over Creator, a fully paid plan wins over one on grace, and stable IDs
  // settle equal plans without metadata churn.
  const candidates = new Map(customerSubscriptions.map((candidate) => [candidate.id, candidate]));
  candidates.set(current.id, current);
  const active = [...candidates.values()].filter((candidate) => (
    candidate.metadata?.clerkUserId === clerkUserId
    && (shouldGrantAccessForStripeSubscriptionStatus(candidate.status) || isInGrace(candidate))
    && classifySubscriptionBillingPurpose({ subscription: candidate, prices }).purpose === 'product_access'
  )).sort((a, b) => {
    const rank = (candidate: BillingSubscriptionSnapshot) => (
      classifySubscriptionBillingPurpose({ subscription: candidate, prices }).offering === 'designer_pass' ? 2 : 1
    );
    const paidInFull = (candidate: BillingSubscriptionSnapshot) => (isInGrace(candidate) ? 0 : 1);
    return rank(b) - rank(a) || paidInFull(b) - paidInFull(a) || a.id.localeCompare(b.id);
  });
  if (active[0]) {
    const winner = active[0];
    return { action: 'paid', subscription: winner, graceEndsAt: isInGrace(winner) ? graceEndsAt(winner)!.toISOString() : null };
  }
  // A past_due plan whose grace has run out ends paid access like unpaid does.
  const graceExpired = current.status === 'past_due' && !isInGrace(current) && graceEndsAt(current) !== null;
  return shouldRevokeAccessForStripeSubscriptionStatus(current.status) || graceExpired
    ? { action: 'free', subscription: current }
    : { action: 'unchanged', subscription: null };
};

/** Product subscriptions of one account that currently grant paid access, grace included. */
export const listPaidProductSubscriptionIds = ({
  clerkUserId,
  subscriptions,
  prices,
  now = new Date(),
}: {
  clerkUserId: string;
  subscriptions: BillingSubscriptionSnapshot[];
  prices: BillingPriceConfiguration;
  now?: Date;
}): string[] => subscriptions.filter((candidate) => {
  if (candidate.metadata?.clerkUserId !== clerkUserId) return false;
  if (classifySubscriptionBillingPurpose({ subscription: candidate, prices }).purpose !== 'product_access') return false;
  if (shouldGrantAccessForStripeSubscriptionStatus(candidate.status)) return true;
  const ends = getPastDueGraceEndsAt(candidate);
  return ends !== null && ends.getTime() > now.getTime();
}).map((candidate) => candidate.id).sort();
