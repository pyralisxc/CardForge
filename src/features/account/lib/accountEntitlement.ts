import {
  getExportEntitlementCopy,
  getProjectCapabilities,
  readLocalCleanExports,
  readOwnerGrant,
  readRolePlan,
  readStripePaidThrough,
  readStripePlan,
  resolvePlan,
  type ExportEntitlementCopy,
  type LibraryAccess,
  type OwnerAccess,
  type Plan,
  type PlanSource,
  type ProjectCapabilities,
  type RoleTag,
} from '@/domain/entitlements';
import { getStripeCustomerIdFromMetadata } from '@/features/billing/client';

type EntitlementEnvironment = Partial<Record<
  | 'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY'
  | 'CLERK_SECRET_KEY'
  | 'NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS',
  string
>>;

type AccountMetadata = Record<string, unknown>;

/** The Contributor profile status as stored, or null when the account has no Contributor role. */
export type ContributorRoleStatus = 'invited' | 'active' | 'inactive' | 'suspended' | null;

export interface ResolveAccountEntitlementInput {
  accountUserId?: string | null;
  authConfigured?: boolean;
  isSignedIn?: boolean;
  emailAddresses?: string[];
  privateMetadata?: AccountMetadata;
  ownerAccess?: OwnerAccess;
  /**
   * Read from the Contributor profile by the server. Only an active profile
   * gives the Contributor tag and the Designer plan that comes with it.
   */
  contributorStatus?: ContributorRoleStatus;
  env?: EntitlementEnvironment;
  now?: Date | string;
}

export interface AccountEntitlement {
  /** The one plan this account has: the strongest of Stripe, Owner grant and role. */
  plan: Plan;
  /** Where that plan comes from. 'none' on Free; 'local' only without sign-in. */
  planSource: PlanSource;
  /** When the plan ends: a grant's end date, or the paid-through date of a Stripe plan that will not renew. */
  planEndsAt: string | null;
  /** Paid-through date of a Stripe plan that will not renew, whatever plan wins. Null while it renews. */
  stripePaidThrough: string | null;
  /** Each source on its own, for People and the plan pages. */
  planSources: { stripe: Plan; grant: Plan; role: Plan };
  /** Owner, active Contributor, or null. Shown as a tag beside the plan. */
  role: RoleTag;
  authorities: {
    /** The account holds the Contributor role in Clerk, whatever its profile status. */
    contributor: boolean;
    owner: boolean;
  };
  contributorStatus: ContributorRoleStatus;
  /** Which shared-library rows the account can see. Derived, never stored. */
  libraryAccess: LibraryAccess;
  accountEmail: string | null;
  accountUserId: string | null;
  authConfigured: boolean;
  canExportClean: boolean;
  capabilities: ProjectCapabilities;
  copy: ExportEntitlementCopy;
  hasStripeCustomer: boolean;
  isSignedIn: boolean;
  ownerAccess: OwnerAccess;
  source: 'clerk' | 'local';
}

const defaultOwnerAccess: OwnerAccess = {
  isOwner: false,
  source: 'none',
};

const readEnvironment = (env?: EntitlementEnvironment): EntitlementEnvironment => env ?? {
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
  CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
  NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS: process.env.NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS,
};

export const isClerkAuthConfigured = (env?: EntitlementEnvironment): boolean => {
  const source = readEnvironment(env);
  return Boolean(source.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && source.CLERK_SECRET_KEY);
};

/** The Contributor role as Owner > People stores it. The profile says whether it is active. */
export const hasContributorRole = (metadata: AccountMetadata | undefined): boolean => (
  Array.isArray(metadata?.cardforgeAuthorityRoles) && metadata.cardforgeAuthorityRoles.includes('contributor')
);

export const readRoleTag = ({ isOwner, contributorRole, contributorStatus }: {
  isOwner: boolean;
  contributorRole: boolean;
  contributorStatus: ContributorRoleStatus;
}): RoleTag => (isOwner ? 'owner' : contributorRole && contributorStatus === 'active' ? 'contributor' : null);

const readLibraryAccess = (plan: Plan, role: RoleTag): LibraryAccess => (
  role ? 'contributor' : plan === 'free' ? 'free' : 'paid'
);

/**
 * Do not admit a local export from a provisional Free plan. The browser's
 * signed-in flag is itself unresolved until the account fetch finishes, so it
 * must not bypass this gate.
 */
export const isExportEntitlementUnresolved = ({
  authConfigured,
  entitlementStatus,
}: {
  authConfigured: boolean;
  entitlementStatus: 'loading' | 'ready' | 'unavailable';
}): boolean => authConfigured && entitlementStatus !== 'ready';

const buildEntitlement = (
  base: Omit<AccountEntitlement, 'canExportClean' | 'capabilities' | 'copy' | 'libraryAccess'>,
): AccountEntitlement => {
  const capabilities = getProjectCapabilities(base.plan);
  return {
    ...base,
    libraryAccess: readLibraryAccess(base.plan, base.role),
    canExportClean: capabilities.canExportClean,
    capabilities,
    copy: getExportEntitlementCopy(base.plan, base.role, base.planEndsAt),
  };
};

export const resolveAccountEntitlement = ({
  accountUserId = null,
  authConfigured,
  isSignedIn = false,
  emailAddresses = [],
  privateMetadata = {},
  ownerAccess = defaultOwnerAccess,
  contributorStatus = null,
  env,
  now,
}: ResolveAccountEntitlementInput = {}): AccountEntitlement => {
  const configured = authConfigured ?? isClerkAuthConfigured(env);
  const common = {
    accountEmail: emailAddresses[0] || null,
    accountUserId,
    authConfigured: configured,
    isSignedIn,
    ownerAccess,
  };

  if (!configured) {
    const plan: Plan = readLocalCleanExports(readEnvironment(env)) ? 'designer' : 'free';
    return buildEntitlement({
      ...common,
      plan,
      planSource: plan === 'free' ? 'none' : 'local',
      planEndsAt: null,
      stripePaidThrough: null,
      planSources: { stripe: 'free', grant: 'free', role: 'free' },
      role: null,
      authorities: { contributor: false, owner: false },
      contributorStatus: null,
      hasStripeCustomer: false,
      source: 'local',
    });
  }

  const signedInMetadata = isSignedIn ? privateMetadata : {};
  const contributorRole = isSignedIn && hasContributorRole(signedInMetadata);
  const status: ContributorRoleStatus = contributorRole ? contributorStatus : null;
  const isOwner = isSignedIn && ownerAccess.isOwner;
  const role = readRoleTag({ isOwner, contributorRole, contributorStatus: status });
  const stripePlan = readStripePlan(signedInMetadata, now);
  const stripePaidThrough = stripePlan === 'free' ? null : readStripePaidThrough(signedInMetadata);
  const resolved = resolvePlan({
    stripePlan,
    stripeEndsAt: stripePaidThrough,
    grant: readOwnerGrant(signedInMetadata, now),
    rolePlan: readRolePlan(role),
  });

  return buildEntitlement({
    ...common,
    plan: resolved.plan,
    planSource: resolved.source,
    planEndsAt: resolved.endsAt,
    stripePaidThrough,
    planSources: { stripe: resolved.stripePlan, grant: resolved.grantPlan, role: resolved.rolePlan },
    role,
    authorities: { contributor: contributorRole, owner: isOwner },
    contributorStatus: status,
    hasStripeCustomer: Boolean(getStripeCustomerIdFromMetadata(signedInMetadata)),
    source: 'clerk',
  });
};
