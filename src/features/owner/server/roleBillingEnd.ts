import { randomUUID } from 'node:crypto';

import type Stripe from 'stripe';

import { discoverAccountBilling } from '@/features/billing/server';
import { createStripeClient } from '@/features/billing/server/stripeClient';

/**
 * When a role gives an account Designer Pass, a paid plan on top of it would
 * charge for what the role already includes. Policy (settled Dec 15): the paid
 * plan stops renewing at the end of the month already paid for. No refund, no
 * early cancel. A failure never removes the role; People shows the cancel as
 * pending until a retry succeeds.
 */
export type RoleBillingEndResult =
  | { outcome: 'nothing_to_end' }
  | { outcome: 'scheduled'; subscriptionIds: string[] }
  | { outcome: 'pending'; message: string };

// Stripe can stop these renewing while keeping the paid period. Any other open
// status (unpaid, paused, incomplete) needs a person to look in Stripe.
const ENDABLE_AT_PERIOD_END = new Set(['active', 'trialing', 'past_due']);

export const endPaidPlanForRole = async ({
  clerkUserId,
  privateMetadata,
  stripe,
}: {
  clerkUserId: string;
  privateMetadata: Record<string, unknown> | null | undefined;
  stripe?: Stripe;
}): Promise<RoleBillingEndResult> => {
  const billing = await discoverAccountBilling({ clerkUserId, privateMetadata: privateMetadata ?? {}, stripe });
  if (billing.state === 'unknown') {
    return { outcome: 'pending', message: 'Their paid plan could not be checked in Stripe, so its cancel is pending. The role is saved. Retry the cancel from People.' };
  }
  if (billing.state === 'clear') return { outcome: 'nothing_to_end' };
  const plans = billing.blocking.filter((subscription) => subscription.purpose === 'product_access');
  if (plans.length === 0) return { outcome: 'nothing_to_end' };

  const client = stripe ?? createStripeClient();
  // One key per People request: a network retry inside this request cannot
  // apply twice, and a later retry from People is a new, deliberate request.
  const requestKey = randomUUID();
  const scheduled: string[] = [];
  for (const subscription of plans.filter((candidate) => ENDABLE_AT_PERIOD_END.has(candidate.status))) {
    try {
      await client.subscriptions.update(
        subscription.id,
        { cancel_at_period_end: true },
        { idempotencyKey: `cardforge-role-designer-end:${subscription.id}:${requestKey}` },
      );
      scheduled.push(subscription.id);
    } catch (error) {
      console.error('A paid plan could not be set to end for a role that includes Designer:', error);
      return { outcome: 'pending', message: 'Stripe did not confirm the cancel, so it is pending. The role is saved. Retry the cancel from People.' };
    }
  }
  const needsReview = plans.filter((candidate) => !ENDABLE_AT_PERIOD_END.has(candidate.status));
  if (needsReview.length) {
    return { outcome: 'pending', message: `Stripe subscription ${needsReview.map((subscription) => `${subscription.id} (${subscription.status})`).join(', ')} cannot be set to end automatically. Review it in Stripe.` };
  }
  return { outcome: 'scheduled', subscriptionIds: scheduled };
};
