import Stripe from 'stripe';

import { discoverAccountBilling, type AccountBillingSubscription } from '@/features/billing/server';
import {
  fetchContributorProfileRows,
  updateContributorProfileControl,
} from '@/features/contributor-access/server';

import { recordOwnerActivity } from './ownerActivityStore';
import { createStripeClient } from '@/features/billing/server/stripeClient';

export const CLERK_WEBHOOK_ACTOR_ID = 'system:clerk-webhook';

/**
 * Supabase side of account deletion, shared by the owner People action and the
 * Clerk `user.deleted` webhook. Contribution attribution is retained; the
 * profile is only deactivated. Safe to repeat.
 */
export const deactivateRetainedProfile = async (userId: string): Promise<void> => {
  const profile = (await fetchContributorProfileRows()).find((row) => row.clerk_user_id === userId);
  if (!profile) return;
  await updateContributorProfileControl({
    contributorId: userId,
    status: 'inactive',
    canDraftCampaigns: false,
    canEditRoadmap: false,
    monthlySubmissionLimitOverride: profile.monthly_submission_limit_override ?? null,
    monthlyPublishedRequirementOverride: profile.monthly_published_requirement_override ?? null,
    ownerNote: profile.owner_note ?? '',
  });
};

// Statuses with a paid or trial period to honor are ended at period end. Others
// (unpaid, paused, incomplete) have no paid period, so they are cancelled now.
const WINDDOWN_AT_PERIOD_END = new Set(['active', 'trialing', 'past_due']);

export type DeletedAccountCleanupResult = {
  userId: string;
  stripe: { endedAtPeriodEnd: string[]; cancelledNow: string[]; alreadyEnding: string[] };
  profileDeactivated: boolean;
  activityRecorded: boolean;
};

export class DeletedAccountCleanupError extends Error {}

/**
 * Cleanup after Clerk reports a user deleted. The sign-in is already gone, so a
 * billable subscription would otherwise keep charging a customer who can no
 * longer reach the Billing Portal. Policy: never refund, never cancel a paid
 * period early; set cancel_at_period_end and flag the account for owner review.
 * Throws when billing cannot be verified or Stripe/Supabase fails, so the
 * webhook answers 5xx and Clerk retries. Every step is idempotent.
 */
export const cleanupDeletedClerkUser = async (
  userId: string,
  options: { stripe?: Stripe } = {},
): Promise<DeletedAccountCleanupResult> => {
  const billing = await discoverAccountBilling({ clerkUserId: userId });
  if (billing.state === 'unknown') {
    throw new DeletedAccountCleanupError(`Billing could not be verified for deleted user (${billing.reason}).`);
  }

  const result: DeletedAccountCleanupResult = {
    userId,
    stripe: {
      endedAtPeriodEnd: [],
      cancelledNow: [],
      alreadyEnding: billing.endingSubscriptions.map((subscription) => subscription.id),
    },
    profileDeactivated: false,
    activityRecorded: false,
  };

  if (billing.state === 'live') {
    const stripe = options.stripe ?? createStripeClient();
    const end = async (subscription: AccountBillingSubscription) => {
      if (WINDDOWN_AT_PERIOD_END.has(subscription.status)) {
        await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true });
        result.stripe.endedAtPeriodEnd.push(subscription.id);
      } else {
        await stripe.subscriptions.cancel(subscription.id);
        result.stripe.cancelledNow.push(subscription.id);
      }
    };
    for (const subscription of billing.blocking) await end(subscription);
  }

  await deactivateRetainedProfile(userId);
  result.profileDeactivated = true;

  const touchedBilling = result.stripe.endedAtPeriodEnd.length + result.stripe.cancelledNow.length > 0;
  // The record is the owner's review flag; only write it when billing changed,
  // so retries and plain deletions do not add noise.
  if (touchedBilling) {
    result.activityRecorded = await recordOwnerActivity({
      actorUserId: CLERK_WEBHOOK_ACTOR_ID,
      action: 'people.account.deleted_in_clerk',
      targetType: 'person',
      targetId: userId,
      summary: 'Clerk reported a deleted account with open Stripe billing; subscriptions were set to end. Review in Stripe.',
      outcome: 'partial',
      metadata: { ...result.stripe, alreadyEnding: result.stripe.alreadyEnding },
    });
  }
  return result;
};
