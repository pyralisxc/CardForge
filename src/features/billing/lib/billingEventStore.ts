import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';

type BillingEventDecision = 'accepted' | 'duplicate' | 'pending' | 'stale';
type BillingEventStatus = 'processed' | 'ignored' | 'failed';

interface BillingRpcClient {
  rpc: (
    name: string,
    parameters: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

interface BillingUpdateClient {
  from: (table: string) => {
    update: (values: Record<string, unknown>) => {
      eq: (column: string, value: string) => PromiseLike<{ error: unknown }>;
    };
  };
}

/**
 * Webhook results the Owner must see. Recorded in resulting_entitlement, so the
 * existing ledger is the record; no Stripe state is copied.
 */
export const BILLING_ATTENTION_OUTCOMES = {
  /** A paid plan was fully refunded for its current period; the subscription was ended and access removed. */
  refundAccessEnded: 'refund_access_ended',
  /** A full refund of an earlier period: recorded, access unchanged. */
  refundEarlierPeriod: 'refund_earlier_period',
  /** A partial refund: recorded, access unchanged. */
  refundPartial: 'refund_partial',
  /** A full refund of a payment that grants no plan access (support): recorded only. */
  refundRecorded: 'refund_recorded',
  /** A chargeback was opened; Stripe needs a response before its deadline. */
  disputeOpen: 'dispute_open',
  /** A chargeback was lost; the subscription was ended and access removed. */
  disputeLostAccessEnded: 'dispute_lost_access_ended',
  /** A chargeback closed in CardForge's favour (or as a warning). */
  disputeClosed: 'dispute_closed',
  /** The account had more than one plan subscription granting access. */
  duplicatePlans: 'paid_duplicate_plans',
  /** The event named a CardForge account that was already deleted. */
  accountMissing: 'account_missing',
} as const;
export type BillingAttentionOutcome = typeof BILLING_ATTENTION_OUTCOMES[keyof typeof BILLING_ATTENTION_OUTCOMES];

const ATTENTION_OUTCOMES = new Set<string>(Object.values(BILLING_ATTENTION_OUTCOMES));
const ACCESS_ENDED_OUTCOMES = new Set<string>([
  BILLING_ATTENTION_OUTCOMES.refundAccessEnded,
  BILLING_ATTENTION_OUTCOMES.disputeLostAccessEnded,
]);
// Outcomes that still need an Owner decision or response, not just awareness.
const ACTION_OUTCOMES = new Set<string>([
  BILLING_ATTENTION_OUTCOMES.disputeOpen,
  BILLING_ATTENTION_OUTCOMES.duplicatePlans,
]);

export interface BillingLedgerMetrics {
  failedEvents: number;
  pendingEvents: number;
  unmatchedEvents: number;
  /** Open disputes and duplicate plans, plus failed events: each needs the Owner. */
  attentionEvents?: number;
  /** Refunds and lost disputes that ended paid access. */
  accessEndedEvents?: number;
}

export interface BillingAttentionEvent {
  eventId: string;
  eventType: string;
  outcome: string;
  createdAt: string | null;
  clerkUserId: string | null;
  subscriptionId: string | null;
  amountCents: number | null;
  currency: string | null;
  note: string | null;
}

type LedgerRow = {
  stripe_event_id?: unknown;
  event_type?: unknown;
  stripe_created_at?: unknown;
  clerk_user_id?: unknown;
  stripe_subscription_id?: unknown;
  amount_cents?: unknown;
  currency?: unknown;
  failure_message?: unknown;
  billing_purpose?: unknown;
  processing_status?: unknown;
  resulting_entitlement?: unknown;
};

interface BillingLedgerReadClient {
  from: (table: string) => {
    select: (columns: string) => {
      gte: (column: string, value: string) => {
        limit: (value: number) => PromiseLike<{
          data: LedgerRow[] | null;
          error: unknown;
        }>;
      };
    };
  };
}

const requireClient = <T>(client: T | null): T => {
  if (!client) throw new Error('Billing event storage is not configured.');
  return client;
};

export const acquireBillingEntitlementLock = async ({
  clerkUserId,
  leaseToken = crypto.randomUUID(),
  client = getSupabaseServerClient(),
}: {
  clerkUserId: string;
  leaseToken?: string;
  client?: BillingRpcClient | null;
}): Promise<string | null> => {
  const { data, error } = await requireClient(client).rpc('cardforge_acquire_billing_entitlement_lock', {
    p_clerk_user_id: clerkUserId,
    p_lease_token: leaseToken,
    p_lease_seconds: 60,
  });
  if (error || typeof data !== 'boolean') {
    console.error('Unable to acquire billing entitlement lock:', error);
    throw new Error('Unable to serialize the product entitlement update.');
  }
  return data ? leaseToken : null;
};

export const releaseBillingEntitlementLock = async ({
  clerkUserId,
  leaseToken,
  client = getSupabaseServerClient(),
}: {
  clerkUserId: string;
  leaseToken: string;
  client?: BillingRpcClient | null;
}): Promise<void> => {
  const { data, error } = await requireClient(client).rpc('cardforge_release_billing_entitlement_lock', {
    p_clerk_user_id: clerkUserId,
    p_lease_token: leaseToken,
  });
  if (error || data !== true) {
    console.error('Unable to release billing entitlement lock:', error);
    throw new Error('Unable to release the product entitlement lock.');
  }
};

export const beginBillingEvent = async ({
  eventId,
  eventCreated,
  eventType,
  customerId,
  subscriptionId,
  clerkUserId,
  billingPurpose,
  billingOffering,
  stripePriceId,
  amountCents,
  currency,
  classificationReason,
  client = getSupabaseServerClient(),
}: {
  eventId: string;
  eventCreated: number;
  eventType: string;
  customerId: string | null;
  subscriptionId: string | null;
  clerkUserId: string | null;
  billingPurpose: 'product_access' | 'creator_support' | 'unmatched';
  billingOffering: 'creator_pass' | 'designer_pass' | 'support_one_time' | 'support_monthly' | null;
  stripePriceId: string | null;
  amountCents: number | null;
  currency: string | null;
  classificationReason: string | null;
  client?: BillingRpcClient | null;
}): Promise<BillingEventDecision> => {
  const { data, error } = await requireClient(client).rpc('cardforge_begin_billing_event_v2', {
    p_stripe_event_id: eventId,
    p_stripe_created: eventCreated,
    p_event_type: eventType,
    p_stripe_customer_id: customerId,
    p_stripe_subscription_id: subscriptionId,
    p_clerk_user_id: clerkUserId,
    p_billing_purpose: billingPurpose,
    p_billing_offering: billingOffering,
    p_stripe_price_id: stripePriceId,
    p_amount_cents: amountCents,
    p_currency: currency,
    p_classification_reason: classificationReason,
  });
  if (error || (data !== 'accepted' && data !== 'duplicate' && data !== 'pending' && data !== 'stale')) {
    console.error('Unable to begin durable billing event:', error);
    throw new Error('Unable to record the Stripe event.');
  }
  return data;
};

export const finishBillingEvent = async ({
  eventId,
  status,
  resultingEntitlement = null,
  failureMessage = null,
  classification,
  client = getSupabaseServerClient(),
}: {
  eventId: string;
  status: BillingEventStatus;
  resultingEntitlement?: string | null;
  failureMessage?: string | null;
  /**
   * The classification this delivery reached. A retried event keeps the row
   * from its first delivery, so a later successful classification replaces an
   * earlier "unmatched" here instead of leaving it miscounted.
   */
  classification?: {
    billingPurpose: 'product_access' | 'creator_support' | 'unmatched';
    billingOffering: string | null;
    classificationReason: string | null;
    subscriptionId?: string | null;
  };
  client?: BillingUpdateClient | null;
}): Promise<void> => {
  const { error } = await requireClient(client)
    .from('cardforge_billing_events')
    .update({
      processing_status: status,
      resulting_entitlement: resultingEntitlement,
      failure_message: failureMessage?.slice(0, 1000) ?? null,
      ...(classification ? {
        billing_purpose: classification.billingPurpose,
        billing_offering: classification.billingOffering,
        classification_reason: classification.classificationReason?.slice(0, 1000) ?? null,
        ...(classification.subscriptionId ? { stripe_subscription_id: classification.subscriptionId } : {}),
      } : {}),
      processed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('stripe_event_id', eventId);
  if (error) {
    console.error('Unable to finish durable billing event:', error);
    throw new Error('Unable to finalize the Stripe event ledger.');
  }
};

const readLedgerRows = async (
  effectiveStart: string,
  client: BillingLedgerReadClient | null,
  columns: string,
): Promise<LedgerRow[]> => {
  const { data, error } = await requireClient(client)
    .from('cardforge_billing_events')
    .select(columns)
    .gte('stripe_created_at', effectiveStart)
    .limit(1000);
  if (error) throw error;
  return data ?? [];
};

const needsAttention = (row: LedgerRow): boolean => row.processing_status === 'failed'
  || (typeof row.resulting_entitlement === 'string' && ACTION_OUTCOMES.has(row.resulting_entitlement));

export const getBillingLedgerMetrics = async ({
  effectiveStart,
  client = getSupabaseServerClient(),
}: {
  effectiveStart: string;
  client?: BillingLedgerReadClient | null;
}): Promise<BillingLedgerMetrics> => {
  const rows = await readLedgerRows(effectiveStart, client, 'processing_status,billing_purpose,resulting_entitlement');
  return {
    failedEvents: rows.filter((row) => row.processing_status === 'failed').length,
    pendingEvents: rows.filter((row) => row.processing_status === 'pending').length,
    unmatchedEvents: rows.filter((row) => row.billing_purpose === 'unmatched').length,
    attentionEvents: rows.filter(needsAttention).length,
    accessEndedEvents: rows.filter((row) => (
      typeof row.resulting_entitlement === 'string' && ACCESS_ENDED_OUTCOMES.has(row.resulting_entitlement)
    )).length,
  };
};

const text = (value: unknown): string | null => typeof value === 'string' && value ? value : null;

/** Newest first: failed events plus every refund, dispute, duplicate-plan or deleted-account outcome. */
export const listBillingAttentionEvents = async ({
  effectiveStart,
  limit = 25,
  client = getSupabaseServerClient(),
}: {
  effectiveStart: string;
  limit?: number;
  client?: BillingLedgerReadClient | null;
}): Promise<BillingAttentionEvent[]> => {
  const rows = await readLedgerRows(
    effectiveStart,
    client,
    'stripe_event_id,event_type,stripe_created_at,clerk_user_id,stripe_subscription_id,amount_cents,currency,failure_message,processing_status,resulting_entitlement',
  );
  return rows
    .filter((row) => row.processing_status === 'failed'
      || (typeof row.resulting_entitlement === 'string' && ATTENTION_OUTCOMES.has(row.resulting_entitlement)))
    .map((row) => ({
      eventId: text(row.stripe_event_id) ?? '',
      eventType: text(row.event_type) ?? '',
      outcome: row.processing_status === 'failed' ? 'failed' : text(row.resulting_entitlement) ?? '',
      createdAt: text(row.stripe_created_at),
      clerkUserId: text(row.clerk_user_id),
      subscriptionId: text(row.stripe_subscription_id),
      amountCents: typeof row.amount_cents === 'number' ? row.amount_cents : null,
      currency: text(row.currency),
      note: text(row.failure_message),
    }))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    .slice(0, limit);
};
