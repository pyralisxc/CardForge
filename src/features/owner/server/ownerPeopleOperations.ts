import { clerkClient } from '@clerk/nextjs/server';

import { resolveOwnerAccessForClerkUser, verifiedEmailAddresses } from '@/domain/entitlements';
import {
  buildOwnerAccountMetadataPatch,
  mapOwnerAccountSummary,
  normalizeOwnerAccountRoleInput,
  resolveAccountEntitlement,
  retiredPlanMetadataPatch,
  type NormalizedOwnerAccountRole,
  type OwnerAccountSummary,
} from '@/features/account/server';
import {
  acquireBillingEntitlementLock,
  discoverAccountBilling,
  releaseBillingEntitlementLock,
  stripeDashboardSubscriptionUrl,
} from '@/features/billing/server';
import {
  CONTRIBUTOR_PROFILE_STATUSES,
  ContributorAccessStoreError,
  fetchContributorProfileRows,
  updateContributorProfileControl,
  upsertContributorProfile,
  type ContributorProfileRow,
  type ContributorProfileStatus,
} from '@/features/contributor-access/server';

import { getCurrentOwnerAccess } from '../lib/serverOwnerAccess';
import { recordOwnerActivity } from './ownerActivityStore';
import { deactivateRetainedProfile } from './deletedAccountCleanup';
import { getOwnerPeople } from './ownerPeopleStore';
import { endPaidPlanForRole, type RoleBillingEndResult } from './roleBillingEnd';

export type OwnerPeopleErrorCode =
  | 'owner_access_required'
  | 'owner_operations_conflict'
  | 'owner_people_unavailable'
  | 'owner_person_billing_active'
  | 'owner_person_billing_unverified'
  | 'owner_person_confirmation_required'
  | 'owner_person_invalid'
  | 'owner_person_protected'
  | 'owner_person_unavailable';

export class OwnerPeopleOperationError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: OwnerPeopleErrorCode,
    public readonly options: { details?: string[]; nextAction?: string; kind?: 'conflict' | 'unavailable' } = {},
  ) {
    super(message);
  }
}

type OwnerActor = {
  userId: string;
  email: string | null;
};

type OwnerPersonAction = 'update' | 'revoke' | 'deactivate_history' | 'end_role_billing';

export interface UpdateOwnerPersonInput {
  action?: unknown;
  userId?: unknown;
  account?: Record<string, unknown>;
  contributor?: Record<string, unknown>;
}

export interface DeleteOwnerPersonInput {
  userId?: unknown;
  confirmation?: unknown;
}

const requireOwnerActor = async (): Promise<OwnerActor> => {
  const owner = await getCurrentOwnerAccess();
  if (!owner.isOwner || !owner.userId) {
    throw new OwnerPeopleOperationError(
      'Owner access is required.',
      403,
      'owner_access_required',
    );
  }
  return { userId: owner.userId, email: owner.email };
};

const normalizeNullableOverride = (
  value: unknown,
  minimum: number,
  maximum: number,
): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new OwnerPeopleOperationError(
      `Contributor override must be between ${minimum} and ${maximum}, or left blank.`,
      400,
      'owner_person_invalid',
    );
  }
  return Math.trunc(parsed);
};

const findProfile = async (contributorId: string): Promise<ContributorProfileRow | null> => (
  (await fetchContributorProfileRows()).find((profile) => profile.clerk_user_id === contributorId) ?? null
);

const normalizeAction = (value: unknown): OwnerPersonAction => (
  value === 'revoke' || value === 'deactivate_history' || value === 'end_role_billing' ? value : 'update'
);

const requireUserId = (value: unknown): string => {
  const userId = typeof value === 'string' ? value.trim() : '';
  if (!userId) {
    throw new OwnerPeopleOperationError(
      'Choose an account or retained profile.',
      400,
      'owner_person_invalid',
    );
  }
  return userId;
};

export const getOwnerPeopleForCurrentOwner = async (options: Parameters<typeof getOwnerPeople>[0]) => {
  await requireOwnerActor();
  return getOwnerPeople(options);
};

const normalizeProfileStatusValue = (value: unknown): ContributorProfileStatus | null => (
  typeof value === 'string' && CONTRIBUTOR_PROFILE_STATUSES.includes(value as ContributorProfileStatus)
    ? value as ContributorProfileStatus
    : null
);

const sameAccountRole = (a: NormalizedOwnerAccountRole, b: NormalizedOwnerAccountRole): boolean => (
  a.commercialPlan === b.commercialPlan
  && a.grantEndsAt === b.grantEndsAt
  && a.contributor === b.contributor
  && a.owner === b.owner
  && a.note === b.note
);

export interface UpdateOwnerPersonResult {
  account: OwnerAccountSummary | null;
  warnings: string[];
  /** What happened to a paid plan when the role came to include Designer Pass. */
  roleBilling: RoleBillingEndResult | null;
}

export const updateOwnerPerson = async (
  input: UpdateOwnerPersonInput,
): Promise<UpdateOwnerPersonResult> => {
  const owner = await requireOwnerActor();
  const action = normalizeAction(input.action);
  const userId = requireUserId(input.userId);
  if (userId === owner.userId && (action === 'revoke' || action === 'deactivate_history')) {
    throw new OwnerPeopleOperationError(
      'The signed-in owner cannot revoke their own access.',
      400,
      'owner_person_protected',
    );
  }

  let entitlementLock: { userId: string; token: string; acquiredAt: number } | null = null;
  try {
    if (action !== 'deactivate_history') {
      const token = await acquireBillingEntitlementLock({ clerkUserId: userId });
      if (!token) {
        throw new OwnerPeopleOperationError(
          'This account is being updated. Retry in a moment.',
          409,
          'owner_operations_conflict',
        );
      }
      entitlementLock = { userId, token, acquiredAt: Date.now() };
    }

    const profile = await findProfile(userId);
    const warnings: string[] = [];
    let account: OwnerAccountSummary | null = null;
    let roleBilling: RoleBillingEndResult | null = null;

    if (action === 'deactivate_history') {
      if (!profile) {
        throw new OwnerPeopleOperationError(
          'Retained contributor profile not found.',
          404,
          'owner_person_unavailable',
        );
      }
      await updateContributorProfileControl({
        contributorId: userId,
        status: 'inactive',
        canDraftCampaigns: false,
        canEditRoadmap: false,
        monthlySubmissionLimitOverride: profile.monthly_submission_limit_override ?? null,
        monthlyPublishedRequirementOverride: profile.monthly_published_requirement_override ?? null,
        ownerNote: profile.owner_note ?? '',
      });
    } else {
      const client = await clerkClient();
      const user = await client.users.getUser(userId);
      const currentAccount = mapOwnerAccountSummary(user);
      const targetOwnerAccess = resolveOwnerAccessForClerkUser(user);
      const emailAddresses = verifiedEmailAddresses(user.emailAddresses);
      const before = resolveAccountEntitlement({ accountUserId: userId, authConfigured: true, isSignedIn: true,
        emailAddresses, privateMetadata: user.privateMetadata, ownerAccess: targetOwnerAccess,
        contributorStatus: profile ? normalizeProfileStatusValue(profile.status) ?? 'inactive' : null });
      const roleGaveDesigner = before.planSources.role === 'designer';
      const currentRole: NormalizedOwnerAccountRole = {
        commercialPlan: currentAccount.ownerCommercialPlan,
        grantEndsAt: currentAccount.ownerCommercialPlan === 'free' ? null : currentAccount.ownerGrantEndsAt,
        contributor: before.authorities.contributor,
        owner: targetOwnerAccess.isOwner,
        note: currentAccount.note,
      };

      if (action === 'end_role_billing') {
        // Retry of a pending cancel. Nothing about the role changes here.
        if (!roleGaveDesigner) {
          throw new OwnerPeopleOperationError(
            'This account\'s role does not include Designer Pass, so its paid plan is theirs to keep or cancel.',
            400,
            'owner_person_invalid',
          );
        }
        account = currentAccount;
        roleBilling = await endPaidPlanForRole({ clerkUserId: userId, privateMetadata: user.privateMetadata });
        if (roleBilling.outcome === 'pending') warnings.push(roleBilling.message);
        if (roleBilling.outcome === 'nothing_to_end') {
          warnings.push('Stripe already shows no paid plan that renews, so nothing was changed. People updates once Stripe\'s change reaches CardForge.');
        }
      } else {
        if (userId === owner.userId && input.account?.owner !== true) {
          throw new OwnerPeopleOperationError(
            'Keep owner access enabled for the signed-in owner.',
            400,
            'owner_person_protected',
          );
        }

        let accountValue: NormalizedOwnerAccountRole;
        if (action === 'revoke') {
          accountValue = { ...currentRole, contributor: false };
        } else {
          const normalized = normalizeOwnerAccountRoleInput(input.account ?? {});
          if (!normalized.ok) {
            throw new OwnerPeopleOperationError(normalized.message, 400, 'owner_person_invalid');
          }
          accountValue = normalized.value;
        }
        const accountUnchanged = action === 'update' && sameAccountRole(accountValue, currentRole);
        if (targetOwnerAccess.source === 'environment' && !accountValue.owner) {
          throw new OwnerPeopleOperationError(
            'This owner is controlled by the Vercel owner-email allowlist. Change that provider setting before removing owner authority.',
            400,
            'owner_person_protected',
          );
        }

        const privateMetadata = action === 'revoke' ? {
          // Revoke only the Contributor role. The grant, Stripe fields and
          // Owner authority stay; the retired plan copies are cleared.
          ...retiredPlanMetadataPatch(),
          cardforgeAuthorityRoles: Array.isArray(user.privateMetadata?.cardforgeAuthorityRoles)
            ? user.privateMetadata.cardforgeAuthorityRoles.filter((role: unknown) => role !== 'contributor') : [],
        } : buildOwnerAccountMetadataPatch({
          existingMetadata: user.privateMetadata ?? {},
          input: accountValue,
        });
        if (!entitlementLock || Date.now() - entitlementLock.acquiredAt >= 30_000) {
          throw new OwnerPeopleOperationError(
            'Account verification took too long. Retry with current state.',
            503,
            'owner_people_unavailable',
          );
        }
        if (!accountUnchanged) {
          await client.users.updateUserMetadata(userId, { privateMetadata });
          account = mapOwnerAccountSummary(await client.users.getUser(userId));
        } else {
          account = currentAccount;
        }

        let nextStatus: ContributorProfileStatus | null = profile ? normalizeProfileStatusValue(profile.status) : null;
        let profileSaved = true;
        if (profile || (action !== 'revoke' && (accountValue.contributor || accountValue.owner))) {
          const status: ContributorProfileStatus = action === 'revoke' || (!accountValue.contributor && !accountValue.owner)
            ? 'inactive'
            : normalizeProfileStatusValue(input.contributor?.status) ?? nextStatus ?? 'active';
          try {
            if (!profile) {
              await upsertContributorProfile({
                contributorId: userId,
                email: account.email,
                firstName: user.firstName,
                lastName: user.lastName,
              });
            }
            await updateContributorProfileControl({
              contributorId: userId,
              status,
              canDraftCampaigns: action !== 'revoke' && input.contributor?.canDraftCampaigns === true,
              canEditRoadmap: action === 'revoke' ? false : typeof input.contributor?.canEditRoadmap === 'boolean' ? input.contributor.canEditRoadmap : undefined,
              coreGrants: action === 'revoke' ? undefined : {
                canSubmitAssets: typeof input.contributor?.canSubmitAssets === 'boolean' ? input.contributor.canSubmitAssets : undefined,
                canReviewAssets: typeof input.contributor?.canReviewAssets === 'boolean' ? input.contributor.canReviewAssets : undefined,
                canSubmitLibrary: typeof input.contributor?.canSubmitLibrary === 'boolean' ? input.contributor.canSubmitLibrary : undefined,
              },
              expectedCanEditRoadmap: typeof input.contributor?.expectedCanEditRoadmap === 'boolean' ? input.contributor.expectedCanEditRoadmap : undefined,
              expectedProfileStatus: normalizeProfileStatusValue(input.contributor?.expectedProfileStatus) ?? undefined,
              monthlySubmissionLimitOverride: normalizeNullableOverride(
                input.contributor?.monthlySubmissionLimitOverride ?? profile?.monthly_submission_limit_override,
                1,
                250,
              ),
              monthlyPublishedRequirementOverride: normalizeNullableOverride(
                input.contributor?.monthlyPublishedRequirementOverride ?? profile?.monthly_published_requirement_override,
                0,
                100,
              ),
              ownerNote: typeof input.contributor?.ownerNote === 'string'
                ? input.contributor.ownerNote
                : profile?.owner_note ?? '',
            });
            nextStatus = status;
          } catch (error) {
            profileSaved = false;
            warnings.push('Account changes may have committed, but the retained contributor profile did not update. Reload this person before reconciling.');
            console.error('Owner people update partially completed:', error);
          }
        }

        // A role that now includes Designer Pass ends any paid plan at the end
        // of its paid month. Only on the change into that role: existing
        // paying contributors are ended from People's retry, on the Owner's word.
        const roleGivesDesigner = accountValue.owner || (accountValue.contributor && nextStatus === 'active');
        const mayHavePaidPlan = account.stripePlan !== 'free' || Boolean(account.stripeCustomerId);
        if (action === 'update' && profileSaved && roleGivesDesigner && !roleGaveDesigner && mayHavePaidPlan) {
          roleBilling = await endPaidPlanForRole({ clerkUserId: userId, privateMetadata: user.privateMetadata });
          if (roleBilling.outcome === 'pending') warnings.push(roleBilling.message);
        }
      }
    }

    const activityRecorded = await recordOwnerActivity({
      actorUserId: owner.userId,
      actorEmail: owner.email,
      action: `people.${action}`,
      targetType: 'person',
      targetId: userId,
      summary: action === 'revoke'
        ? 'Removed the Contributor role while keeping the grant, billing and contribution history.'
        : action === 'deactivate_history'
          ? 'Deactivated a contributor profile whose Clerk account is no longer present.'
          : action === 'end_role_billing'
            ? 'Set a paid plan to end because the account\'s role includes Designer Pass.'
            : 'Updated plan grant, role and contributor controls.',
      outcome: warnings.length ? 'partial' : 'succeeded',
      metadata: {
        warnings,
        ...(roleBilling?.outcome === 'scheduled' ? { stripeSubscriptionsSetToEnd: roleBilling.subscriptionIds } : {}),
      },
    });
    if (!activityRecorded) warnings.push('The change completed, but owner history could not record it.');
    return { account, warnings, roleBilling };
  } finally {
    if (entitlementLock) {
      await releaseBillingEntitlementLock({
        clerkUserId: entitlementLock.userId,
        leaseToken: entitlementLock.token,
      });
    }
  }
};

export type OwnerPersonDeletionResult = {
  userId: string;
  outcome: 'committed' | 'uncertain';
  committed: true | null;
  profileReconciled: boolean | null;
  activityRecorded: boolean | null;
  reconciliationComplete: boolean;
  retryable: false;
  nextAction: 'none' | 'read';
  warnings: string[];
};

export const deleteOwnerPerson = async (
  input: DeleteOwnerPersonInput,
): Promise<OwnerPersonDeletionResult> => {
  const owner = await requireOwnerActor();
  const userId = requireUserId(input.userId);
  const confirmation = typeof input.confirmation === 'string' ? input.confirmation.trim().toLowerCase() : '';
  if (userId === owner.userId) {
    throw new OwnerPeopleOperationError(
      'The signed-in owner account cannot be deleted here.',
      400,
      'owner_person_protected',
    );
  }

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const account = mapOwnerAccountSummary(user);
  const targetOwnerAccess = resolveOwnerAccessForClerkUser(user);
  if (targetOwnerAccess.isOwner) {
    throw new OwnerPeopleOperationError(
      targetOwnerAccess.source === 'environment'
        ? 'Remove this email from the Vercel owner allowlist before deleting the account.'
        : 'Remove owner authority before deleting this account.',
      400,
      'owner_person_protected',
    );
  }
  if (!confirmation || confirmation !== (account.email ?? userId).toLowerCase()) {
    throw new OwnerPeopleOperationError(
      `Type ${account.email ?? userId} to confirm account deletion.`,
      400,
      'owner_person_confirmation_required',
    );
  }

  // Stripe owns the subscription lifecycle and Billing Portal needs the account's
  // own sign-in, so deleting the identity first would strand a billable
  // subscription. Read every trusted customer now; never cancel or refund here.
  const billing = await discoverAccountBilling({ clerkUserId: userId, privateMetadata: user.privateMetadata });
  if (billing.state === 'unknown') {
    throw new OwnerPeopleOperationError(
      'Billing for this account could not be verified, so deletion is blocked. An unavailable billing check is not evidence that nothing is owed.',
      503,
      'owner_person_billing_unverified',
      { kind: 'unavailable', nextAction: 'Try again shortly. If it persists, check Stripe for this account\'s subscriptions before deleting.' },
    );
  }
  if (billing.state === 'live') {
    const links = billing.blocking.map((subscription) => `${subscription.id} (${subscription.status}): ${stripeDashboardSubscriptionUrl(subscription)}`);
    throw new OwnerPeopleOperationError(
      `This account still has ${billing.blocking.length === 1 ? 'a billable Stripe subscription' : `${billing.blocking.length} billable Stripe subscriptions`}. Deleting its sign-in would remove the customer's normal way to manage or cancel billing.`,
      409,
      'owner_person_billing_active',
      {
        kind: 'conflict',
        details: links,
        nextAction: `Cancel ${billing.blocking.map((subscription) => `${subscription.id} (${stripeDashboardSubscriptionUrl(subscription)})`).join(', ')} in the Stripe Dashboard, then delete the account again.`,
      },
    );
  }
  const billingWarnings = billing.endingSubscriptions.length
    ? [`Stripe subscription ${billing.endingSubscriptions.map((subscription) => subscription.id).join(', ')} was already set to end and will not renew; access paid through its current period ended with this account.`]
    : [];

  try {
    await client.users.deleteUser(userId);
  } catch {
    // No acknowledgement means no commit claim, even if the provider applied it.
    return { userId, outcome: 'uncertain', committed: null, profileReconciled: null, activityRecorded: null,
      reconciliationComplete: false, retryable: false, nextAction: 'read',
      warnings: ['Clerk account deletion is unconfirmed. Read this exact identity before any further action; do not repeat deletion automatically.'] };
  }

  const warnings: string[] = [...billingWarnings];
  let profileReconciled = false;
  try {
    await deactivateRetainedProfile(userId);
    profileReconciled = true;
  } catch {
    warnings.push('The Clerk account was deleted, but retained-profile reconciliation is incomplete. Read retained history and use Deactivate retained profile if needed; do not delete the account again.');
  }

  let activityRecorded = false;
  try {
    activityRecorded = await recordOwnerActivity({
      actorUserId: owner.userId,
      actorEmail: owner.email,
      action: 'people.account.delete',
      targetType: 'person',
      targetId: userId,
      summary: 'Deleted a Clerk account and preserved its historical CardForge contribution attribution.',
      outcome: warnings.length ? 'partial' : 'succeeded',
      metadata: { email: account.email, warnings },
    });
  } catch { /* Provider commit remains authoritative if history is unavailable. */ }
  if (!activityRecorded) warnings.push('The deletion completed, but owner history could not record it. Do not repeat deletion.');
  const reconciliationComplete = profileReconciled && activityRecorded;
  return { userId, outcome: 'committed', committed: true, profileReconciled, activityRecorded,
    reconciliationComplete, retryable: false, nextAction: reconciliationComplete ? 'none' : 'read', warnings };
};

export const ownerPeopleErrorFromUnknown = (error: unknown): OwnerPeopleOperationError | null => {
  if (error instanceof OwnerPeopleOperationError) return error;
  if (error instanceof ContributorAccessStoreError) {
    return new OwnerPeopleOperationError(
      error.message,
      error.status,
      error.status >= 500 ? 'owner_people_unavailable' : 'owner_person_invalid',
    );
  }
  return null;
};
