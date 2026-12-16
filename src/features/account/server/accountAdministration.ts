import {
  isPaidPlan,
  readOwnerGrant,
  readStripePlan,
  type Plan,
} from '@/domain/entitlements';

export type OwnerManagedCommercialPlan = Plan;

/**
 * What Owner > People writes. People is the only writer of the Owner grant and
 * the roles; Stripe sync is the only writer of the Stripe fields. The plan an
 * account has is never stored.
 */
export interface OwnerAccountRoleInput {
  commercialPlan?: unknown;
  grantEndsAt?: unknown;
  contributor?: unknown;
  owner?: unknown;
  note?: unknown;
}

export interface NormalizedOwnerAccountRole {
  /** The Owner grant. 'free' means no grant. */
  commercialPlan: OwnerManagedCommercialPlan;
  /** Optional end date for the grant, ISO. Null for a grant without one. */
  grantEndsAt: string | null;
  contributor: boolean;
  owner: boolean;
  note: string;
}

export type OwnerAccountRoleInputResult =
  | { ok: true; value: NormalizedOwnerAccountRole }
  | { ok: false; message: string };

export interface OwnerAccountSummary {
  id: string;
  email: string | null;
  name: string;
  /** The Owner grant as People set it, or 'free' for none. */
  ownerCommercialPlan: OwnerManagedCommercialPlan;
  /** The grant's own end date, even after it has passed. */
  ownerGrantEndsAt: string | null;
  /** The plan Stripe currently gives, from the Stripe sync's fields. */
  stripePlan: Plan;
  contributorAuthority: boolean;
  isOwner: boolean;
  createdAt: string | null;
  lastSignInAt: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  /** True when Stripe reports the paid plan will not renew after this period. */
  stripeEndsAtPeriodEnd: boolean;
  note: string;
}

const normalizeNote = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/[ \t]+/g, ' ').slice(0, 300) : '';

const normalizePlan = (value: unknown): OwnerManagedCommercialPlan | null =>
  value === 'free' || isPaidPlan(value) ? value : null;

const getString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const toIsoFromMs = (value: unknown): string | null =>
  typeof value === 'number' && Number.isFinite(value) ? new Date(value).toISOString() : null;

const normalizeGrantEndsAt = (value: unknown): { ok: true; value: string | null } | { ok: false } => {
  if (value === null || value === undefined || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false };
  // A bare date means the grant runs through the end of that day (UTC).
  const candidate = /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? `${value.trim()}T23:59:59.999Z` : value.trim();
  const date = new Date(candidate);
  return Number.isNaN(date.getTime()) ? { ok: false } : { ok: true, value: date.toISOString() };
};

export const normalizeOwnerAccountRoleInput = (input: OwnerAccountRoleInput): OwnerAccountRoleInputResult => {
  const commercialPlan = normalizePlan(input.commercialPlan);
  if (!commercialPlan) return { ok: false, message: 'Choose Free, Creator Pass or Designer Pass for the grant.' };
  const grantEndsAt = normalizeGrantEndsAt(input.grantEndsAt);
  if (!grantEndsAt.ok) return { ok: false, message: 'Enter the grant end date as a date, or leave it blank.' };

  return {
    ok: true,
    value: {
      commercialPlan,
      grantEndsAt: commercialPlan === 'free' ? null : grantEndsAt.value,
      contributor: input.contributor === true,
      owner: input.owner === true,
      note: normalizeNote(input.note),
    },
  };
};

/**
 * Fields older builds stored as a copy of the plan or as a parallel access
 * mode. Clerk merges metadata, so null removes them on the next People save.
 */
export const RETIRED_PLAN_METADATA_FIELDS = [
  'cardforgeAccess',
  'cardforgeCommercialPlan',
  'cardforgeAccessExpiresAt',
  'cardforgeFounderBetaClaimedAt',
] as const;

export const retiredPlanMetadataPatch = (): Record<string, null> => Object.fromEntries(
  RETIRED_PLAN_METADATA_FIELDS.map((field) => [field, null]),
);

export const buildOwnerAccountMetadataPatch = ({
  existingMetadata = {},
  input,
}: {
  existingMetadata?: Record<string, unknown>;
  input: NormalizedOwnerAccountRole;
}): Record<string, unknown> => {
  const existingRoles = Array.isArray(existingMetadata.cardforgeAuthorityRoles)
    ? existingMetadata.cardforgeAuthorityRoles.filter((role): role is string => typeof role === 'string' && role !== 'contributor')
    : [];
  const authorityRoles = input.contributor ? [...existingRoles, 'contributor'] : existingRoles;
  return {
    ...retiredPlanMetadataPatch(),
    cardforgeOwnerCommercialPlan: input.commercialPlan,
    cardforgeOwnerGrantEndsAt: input.commercialPlan === 'free' ? null : input.grantEndsAt,
    cardforgeAuthorityRoles: authorityRoles,
    cardforgeRole: input.owner ? 'owner' : '',
    cardforgeOwnerNote: input.note,
    cardforgeOwnerUpdatedAt: new Date().toISOString(),
  };
};

export const mapOwnerAccountSummary = (user: {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  createdAt?: number | null;
  lastSignInAt?: number | null;
  emailAddresses?: Array<{ emailAddress?: string | null }>;
  privateMetadata?: Record<string, unknown> | null;
  publicMetadata?: Record<string, unknown> | null;
}, now?: Date): OwnerAccountSummary => {
  const metadata = user.privateMetadata ?? {};
  const grantPlan = normalizePlan(metadata.cardforgeOwnerCommercialPlan) ?? 'free';
  const contributorAuthority = Array.isArray(metadata.cardforgeAuthorityRoles)
    && metadata.cardforgeAuthorityRoles.includes('contributor');
  const firstName = getString(user.firstName) ?? '';
  const lastName = getString(user.lastName) ?? '';
  const name = `${firstName} ${lastName}`.trim();
  // Keep the grant's own end date visible in People even after it passes, so
  // the Owner can see why the grant no longer counts.
  const rawGrantEnd = getString(metadata.cardforgeOwnerGrantEndsAt);
  const activeGrant = readOwnerGrant(metadata, now);

  return {
    id: user.id,
    email: user.emailAddresses?.[0]?.emailAddress ?? null,
    name,
    ownerCommercialPlan: grantPlan,
    ownerGrantEndsAt: grantPlan === 'free' ? null : activeGrant.endsAt ?? rawGrantEnd,
    stripePlan: readStripePlan(metadata, now),
    contributorAuthority,
    isOwner: metadata.cardforgeRole === 'owner',
    createdAt: toIsoFromMs(user.createdAt),
    lastSignInAt: toIsoFromMs(user.lastSignInAt),
    stripeCustomerId: getString(metadata.cardforgeStripeCustomerId),
    stripeSubscriptionId: getString(metadata.cardforgeStripeSubscriptionId),
    stripeEndsAtPeriodEnd: metadata.cardforgeStripeEndsAtPeriodEnd === true,
    note: getString(metadata.cardforgeOwnerNote) ?? '',
  };
};
