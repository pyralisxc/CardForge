import { clerkClient, currentUser } from '@clerk/nextjs/server';
import { unstable_rethrow } from 'next/navigation';

import {
  hasContributorRole,
  isClerkAuthConfigured,
  resolveAccountEntitlement,
  type AccountEntitlement,
  type ContributorRoleStatus,
} from '@/features/account/lib/accountEntitlement';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { resolveOwnerAccess, verifiedEmailAddresses, type ClerkEmailLike, type OwnerAccess } from '@/domain/entitlements';
import { resolveWithTimeoutOrThrow } from '@/shared/asyncTimeout';

const CLERK_USER_READ_TIMEOUT_MS = 3000;

type Metadata = Record<string, unknown>;

interface ClerkUserLike {
  id: string;
  emailAddresses: ClerkEmailLike[];
  primaryEmailAddress?: { emailAddress: string } | null;
  firstName?: string | null;
  lastName?: string | null;
  publicMetadata?: Metadata;
  privateMetadata?: Metadata;
}

export interface CardforgeServerUser {
  id: string;
  email: string | null;
  emailAddresses: string[];
  firstName: string | null;
  lastName: string | null;
  publicMetadata: Metadata;
  privateMetadata: Metadata;
  source: 'clerk_user';
}

export interface CardforgeServerUserAccess {
  authConfigured: boolean;
  user: CardforgeServerUser | null;
  ownerAccess: OwnerAccess & { userId: string | null; email: string | null };
}

export class AccountIdentityUnavailableError extends Error {
  readonly status = 503;

  constructor(message = 'Account identity is temporarily unavailable.') {
    super(message);
    this.name = 'AccountIdentityUnavailableError';
  }
}

export const resolveOwnerAccessForServerUser = (
  authConfigured: boolean,
  user: CardforgeServerUser | null,
): OwnerAccess & { userId: string | null; email: string | null } => {
  if (!authConfigured) {
    return { isOwner: false, source: 'none', userId: null, email: null };
  }

  const access = resolveOwnerAccess({
    authConfigured,
    isSignedIn: Boolean(user),
    emailAddresses: user?.emailAddresses ?? [],
    publicMetadata: user?.publicMetadata,
    privateMetadata: user?.privateMetadata,
  });

  return {
    ...access,
    userId: user?.id ?? null,
    email: user?.email ?? user?.emailAddresses[0] ?? null,
  };
};

const toCardforgeUserFromClerk = (user: ClerkUserLike): CardforgeServerUser => {
  const emailAddresses = verifiedEmailAddresses(user.emailAddresses);
  return {
    id: user.id,
    email: user.primaryEmailAddress?.emailAddress ?? emailAddresses[0] ?? null,
    emailAddresses,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    publicMetadata: user.publicMetadata ?? {},
    privateMetadata: user.privateMetadata ?? {},
    source: 'clerk_user',
  };
};

const createCardforgeUserAccess = (
  authConfigured: boolean,
  user: CardforgeServerUser | null,
): CardforgeServerUserAccess => ({
  authConfigured,
  user,
  ownerAccess: resolveOwnerAccessForServerUser(authConfigured, user),
});

/**
 * The Contributor tag and the Designer plan that comes with it need an active
 * profile. When the profile store cannot answer, the account read fails with a
 * retryable error rather than showing a Contributor as Free.
 */
const readContributorStatus = async (access: CardforgeServerUserAccess): Promise<ContributorRoleStatus> => {
  const user = access.user;
  if (!access.authConfigured || !user || access.ownerAccess.isOwner || !hasContributorRole(user.privateMetadata)) {
    return null;
  }
  // Read the one status column here rather than through contributor-access,
  // which itself depends on account. No row, or an unknown value, is inactive.
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new AccountIdentityUnavailableError('Contributor access is temporarily unavailable.');
  let data: unknown[] | null = null;
  let error: unknown = null;
  try {
    ({ data, error } = await resolveWithTimeoutOrThrow(
      Promise.resolve(supabase
        .from('cardforge_contributor_profiles')
        .select('status')
        .eq('clerk_user_id', user.id)
        .limit(1)),
      CLERK_USER_READ_TIMEOUT_MS,
    ));
  } catch (caught) {
    error = caught;
  }
  if (error) {
    console.error('Unable to read Contributor status for account entitlement:', error);
    throw new AccountIdentityUnavailableError('Contributor access is temporarily unavailable.');
  }
  const status = (data?.[0] as { status?: unknown } | undefined)?.status;
  return CONTRIBUTOR_ROLE_STATUSES.has(status as never) ? status as ContributorRoleStatus : 'inactive';
};

const CONTRIBUTOR_ROLE_STATUSES = new Set<ContributorRoleStatus>(['invited', 'active', 'inactive', 'suspended']);

export const resolveCardforgeEntitlementForAccess = async (
  access: CardforgeServerUserAccess,
): Promise<AccountEntitlement> => {
  const contributorStatus = await readContributorStatus(access);
  return resolveAccountEntitlement({
    contributorStatus,
    accountUserId: access.user?.id ?? null,
    authConfigured: access.authConfigured,
    isSignedIn: Boolean(access.user),
    emailAddresses: access.user?.emailAddresses ?? [],
    privateMetadata: access.user?.privateMetadata ?? {},
    ownerAccess: access.ownerAccess,
  });
};

export const getCardforgeUserAccessForUserId = async (
  userId: string,
): Promise<CardforgeServerUserAccess> => {
  const authConfigured = isClerkAuthConfigured();
  if (!authConfigured) return createCardforgeUserAccess(false, null);

  let fullUser;
  try {
    fullUser = await resolveWithTimeoutOrThrow(
      Promise.resolve().then(async () => {
        const client = await clerkClient();
        return client.users.getUser(userId);
      }),
      CLERK_USER_READ_TIMEOUT_MS,
    );
  } catch (error) {
    console.error('Unable to resolve CardForge account identity by user id:', error);
    throw new AccountIdentityUnavailableError();
  }

  return createCardforgeUserAccess(
    authConfigured,
    fullUser ? toCardforgeUserFromClerk(fullUser) : null,
  );
};

export const getCardforgeEntitlementForUserId = async (
  userId: string,
): Promise<AccountEntitlement> => (
  resolveCardforgeEntitlementForAccess(await getCardforgeUserAccessForUserId(userId))
);

export const getCurrentCardforgeUserAccess = async (): Promise<CardforgeServerUserAccess> => {
  const authConfigured = isClerkAuthConfigured();
  if (!authConfigured) return createCardforgeUserAccess(false, null);

  let fullUser;
  try {
    fullUser = await resolveWithTimeoutOrThrow(
      Promise.resolve().then(() => currentUser()),
      CLERK_USER_READ_TIMEOUT_MS,
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error('Unable to resolve current CardForge account identity:', error);
    throw new AccountIdentityUnavailableError();
  }

  return createCardforgeUserAccess(
    authConfigured,
    fullUser ? toCardforgeUserFromClerk(fullUser) : null,
  );
};

export const getCurrentCardforgeEntitlement = async (): Promise<AccountEntitlement> => (
  resolveCardforgeEntitlementForAccess(await getCurrentCardforgeUserAccess())
);
