import Stripe from 'stripe';
import { syncSubscriptionAccessDetailed, type SubscriptionAccessSync } from './syncSubscriptionAccess';

import {
  BILLING_ATTENTION_OUTCOMES,
  beginBillingEvent,
  classifyBillingPurpose,
  classifySubscriptionBillingPurpose,
  canBillingPurposeUpdateProductEntitlement,
  finishBillingEvent,
} from '@/features/billing/server';
import type { BillingOffering, ClassifiedBillingPurpose } from '@/features/billing/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import { getProductAccessPriceConfiguration } from '@/features/billing/server/planCatalogServer';
import { createStripeClient } from '@/features/billing/server/stripeClient';
import { scheduleOperationalErrorReport } from '@/infrastructure/observability/operationalAlerts';

const getStripeObjectId = (value: string | { id: string } | null | undefined): string | null => {
  if (!value) return null;
  if (typeof value === 'string') return value;
  return value.id;
};

const getCheckoutSessionUserId = (session: Stripe.Checkout.Session): string | null =>
  session.client_reference_id ?? session.metadata?.clerkUserId ?? null;

const CHARGE_EVENT_TYPES = new Set(['charge.refunded', 'charge.dispute.created', 'charge.dispute.closed']);
const CLOSED_SUBSCRIPTION_STATUSES = new Set(['canceled', 'incomplete_expired']);

interface BillingEventContext {
  amountCents: number | null;
  billingOffering: BillingOffering | null;
  billingPurpose: ClassifiedBillingPurpose;
  classificationReason: string | null;
  clerkUserId: string | null;
  currency: string | null;
  customerId: string | null;
  stripePriceId: string | null;
  subscriptionId: string | null;
  /** The charge's invoice, for refunds and disputes of a subscription payment. */
  invoiceId?: string | null;
  /** Metadata on the Stripe object says it is a CardForge payment, whatever the price lookup decided. */
  claimsCardforgePurpose: boolean;
}
const unmatchedContext = (reason: string): BillingEventContext => ({
  amountCents: null,
  billingOffering: null,
  billingPurpose: 'unmatched',
  classificationReason: reason,
  clerkUserId: null,
  currency: null,
  customerId: null,
  stripePriceId: null,
  subscriptionId: null,
  claimsCardforgePurpose: false,
});

const claimsCardforgePurpose = (metadata: Record<string, string | null> | null | undefined): boolean => (
  metadata?.billingPurpose === 'product_access' || metadata?.billingPurpose === 'creator_support'
);

const getBillingPriceConfiguration = async () => ({
  ...(await getProductAccessPriceConfiguration()),
  supportCurrency: process.env.STRIPE_SUPPORT_CURRENCY,
  supportMonthlyPriceIds: {
    100: process.env.STRIPE_SUPPORT_MONTHLY_1_PRICE_ID,
    500: process.env.STRIPE_SUPPORT_MONTHLY_5_PRICE_ID,
    1000: process.env.STRIPE_SUPPORT_MONTHLY_10_PRICE_ID,
    2000: process.env.STRIPE_SUPPORT_MONTHLY_20_PRICE_ID,
  },
});
type BillingPriceConfiguration = Awaited<ReturnType<typeof getBillingPriceConfiguration>>;

const subscriptionContext = (
  subscription: Stripe.Subscription,
  prices: BillingPriceConfiguration,
): BillingEventContext => {
  const firstPrice = subscription.items.data[0]?.price;
  const priceIds = subscription.items.data.map(({ price }) => price.id);
  const classification = classifySubscriptionBillingPurpose({ subscription, prices });
  return {
    amountCents: firstPrice?.unit_amount ?? null,
    billingOffering: classification.offering,
    billingPurpose: classification.purpose,
    classificationReason: classification.reason,
    customerId: getStripeObjectId(subscription.customer),
    subscriptionId: subscription.id,
    clerkUserId: subscription.metadata?.clerkUserId ?? null,
    currency: firstPrice?.currency ?? null,
    stripePriceId: priceIds.length === 1 ? priceIds[0] : null,
    claimsCardforgePurpose: claimsCardforgePurpose(subscription.metadata),
  };
};

/**
 * A refund or dispute names a payment, not a plan. Follow the payment to its
 * invoice and subscription and classify that subscription; a payment with no
 * invoice is a one-time support payment or not CardForge's. Provider errors
 * throw so Stripe retries the delivery.
 */
const getPaymentContext = async (
  stripe: Stripe,
  prices: BillingPriceConfiguration,
  paymentIntentId: string | null,
  amountCents: number,
  currency: string,
): Promise<BillingEventContext> => {
  const base = { amountCents, currency };
  if (!paymentIntentId) return { ...unmatchedContext('The payment has no PaymentIntent.'), ...base };
  const payments = await stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: paymentIntentId },
    limit: 1,
  });
  const invoiceId = getStripeObjectId(payments.data[0]?.invoice as string | { id: string } | undefined);
  if (invoiceId) {
    const invoice = await stripe.invoices.retrieve(invoiceId);
    const subscriptionId = getStripeObjectId(invoice.parent?.subscription_details?.subscription as string | { id: string } | null | undefined);
    if (!subscriptionId) return { ...unmatchedContext('The invoice belongs to no subscription.'), ...base, invoiceId };
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    return { ...subscriptionContext(subscription, prices), ...base, invoiceId };
  }
  const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (paymentIntent.metadata?.billingPurpose === 'creator_support') {
    return {
      ...unmatchedContext(''),
      ...base,
      billingPurpose: 'creator_support',
      billingOffering: 'support_one_time',
      classificationReason: null,
      clerkUserId: paymentIntent.metadata.clerkUserId ?? null,
      customerId: getStripeObjectId(paymentIntent.customer as string | { id: string } | null),
      claimsCardforgePurpose: true,
    };
  }
  return {
    ...unmatchedContext('The payment is not a CardForge plan or support payment.'),
    ...base,
    claimsCardforgePurpose: claimsCardforgePurpose(paymentIntent.metadata),
  };
};

const getBillingEventContext = async (event: Stripe.Event, stripe: Stripe): Promise<BillingEventContext> => {
  const prices = await getBillingPriceConfiguration();

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object as Stripe.Checkout.Session;
    const lineItems = await stripe.checkout.sessions.listLineItems(session.id, { limit: 10 });
    const priceIds = lineItems.data
      .map((lineItem) => lineItem.price?.id)
      .filter((priceId): priceId is string => Boolean(priceId));
    const classification = classifyBillingPurpose({
      metadata: session.metadata,
      mode: session.mode,
      priceIds,
      amountCents: session.amount_total,
      currency: session.currency,
      prices,
    });
    return {
      amountCents: session.amount_total,
      billingOffering: classification.offering,
      billingPurpose: classification.purpose,
      classificationReason: classification.reason,
      customerId: getStripeObjectId(session.customer),
      subscriptionId: getStripeObjectId(session.subscription),
      clerkUserId: getCheckoutSessionUserId(session),
      currency: session.currency,
      stripePriceId: priceIds.length === 1 ? priceIds[0] : null,
      claimsCardforgePurpose: claimsCardforgePurpose(session.metadata),
    };
  }
  if (
    event.type === 'customer.subscription.created'
    || event.type === 'customer.subscription.updated'
    || event.type === 'customer.subscription.deleted'
  ) {
    return subscriptionContext(event.data.object as Stripe.Subscription, prices);
  }
  if (event.type === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge;
    return getPaymentContext(stripe, prices, getStripeObjectId(charge.payment_intent), charge.amount_refunded, charge.currency);
  }
  if (event.type === 'charge.dispute.created' || event.type === 'charge.dispute.closed') {
    const dispute = event.data.object as Stripe.Dispute;
    return getPaymentContext(stripe, prices, getStripeObjectId(dispute.payment_intent), dispute.amount, dispute.currency);
  }
  return unmatchedContext(`Unsupported Stripe event type: ${event.type}`);
};

interface EventResult {
  resultingEntitlement: string;
  note?: string;
}

const describeSync = (sync: SubscriptionAccessSync): EventResult => {
  if (sync.outcome === 'account_missing') {
    return {
      resultingEntitlement: BILLING_ATTENTION_OUTCOMES.accountMissing,
      note: 'The CardForge account was deleted before this event arrived. No account was changed or recreated.',
    };
  }
  if (sync.paidProductSubscriptionIds.length > 1) {
    return {
      resultingEntitlement: BILLING_ATTENTION_OUTCOMES.duplicatePlans,
      note: `This account has ${sync.paidProductSubscriptionIds.length} plan subscriptions granting access (${sync.paidProductSubscriptionIds.join(', ')}). Access follows the strongest; cancel or refund the extra one in Stripe.`,
    };
  }
  return { resultingEntitlement: sync.outcome };
};

/**
 * Ends paid access for a refund or lost dispute by ending the subscription in
 * Stripe now, so it cannot renew and charge again, then projecting the result.
 * Stripe stays the source of truth; CardForge does not keep a parallel flag.
 */
const endPaidAccess = async (
  stripe: Stripe,
  event: Stripe.Event,
  subscriptionId: string,
  outcome: string,
  reason: string,
): Promise<EventResult> => {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (!CLOSED_SUBSCRIPTION_STATUSES.has(subscription.status)) {
    await stripe.subscriptions.cancel(subscriptionId, {
      invoice_now: false,
      prorate: false,
      cancellation_details: { comment: `CardForge ended access: ${reason}` },
    }, { idempotencyKey: `cardforge-end-access-${event.id}` });
  }
  const sync = await syncSubscriptionAccessDetailed(subscriptionId, stripe);
  if (sync.outcome === 'account_missing') return describeSync(sync);
  return { resultingEntitlement: outcome, note: `${reason} Subscription ${subscriptionId} was ended; access is now ${sync.outcome === 'free' ? 'Free' : 'unchanged (another plan or grant remains)'}.` };
};

const handleChargeEvent = async (
  event: Stripe.Event,
  context: BillingEventContext,
  stripe: Stripe,
): Promise<EventResult> => {
  const productSubscription = context.billingPurpose === 'product_access' ? context.subscriptionId : null;
  if (event.type === 'charge.refunded') {
    const charge = event.data.object as Stripe.Charge;
    const fullRefund = charge.refunded || charge.amount_refunded >= charge.amount;
    if (!fullRefund) return { resultingEntitlement: BILLING_ATTENTION_OUTCOMES.refundPartial, note: 'Partial refund recorded. Access is unchanged.' };
    if (!productSubscription) return { resultingEntitlement: BILLING_ATTENTION_OUTCOMES.refundRecorded, note: 'Full refund of a payment that grants no plan access. Recorded only.' };
    // A full refund of the period being used ends that access. A refund of an
    // older period leaves the current, separately paid period alone.
    const subscription = await stripe.subscriptions.retrieve(productSubscription);
    const latestInvoiceId = getStripeObjectId(subscription.latest_invoice as string | { id: string } | null);
    if (!context.invoiceId || latestInvoiceId !== context.invoiceId) {
      return { resultingEntitlement: BILLING_ATTENTION_OUTCOMES.refundEarlierPeriod, note: 'Full refund of an earlier billing period. The current period stays paid, so access is unchanged.' };
    }
    return endPaidAccess(stripe, event, productSubscription, BILLING_ATTENTION_OUTCOMES.refundAccessEnded, 'The current period was fully refunded.');
  }
  const dispute = event.data.object as Stripe.Dispute;
  if (event.type === 'charge.dispute.created') {
    return {
      resultingEntitlement: BILLING_ATTENTION_OUTCOMES.disputeOpen,
      note: `Dispute ${dispute.id} opened (${dispute.reason}). Respond in Stripe before the evidence deadline. Access is unchanged while it is open.`,
    };
  }
  if (dispute.status === 'lost' && productSubscription) {
    return endPaidAccess(stripe, event, productSubscription, BILLING_ATTENTION_OUTCOMES.disputeLostAccessEnded, `Dispute ${dispute.id} was lost.`);
  }
  return {
    resultingEntitlement: BILLING_ATTENTION_OUTCOMES.disputeClosed,
    note: `Dispute ${dispute.id} closed as ${dispute.status}. Access is unchanged.`,
  };
};

const handleStripeEvent = async (
  event: Stripe.Event,
  context: BillingEventContext,
  stripe: Stripe,
): Promise<EventResult> => {
  if (CHARGE_EVENT_TYPES.has(event.type)) return handleChargeEvent(event, context, stripe);
  if (!canBillingPurposeUpdateProductEntitlement(context.billingPurpose)) return { resultingEntitlement: 'unchanged' };
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;
      return context.subscriptionId
        ? describeSync(await syncSubscriptionAccessDetailed(context.subscriptionId, stripe, session.id))
        : { resultingEntitlement: 'unchanged' };
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      return describeSync(await syncSubscriptionAccessDetailed((event.data.object as Stripe.Subscription).id, stripe));
    default:
      return { resultingEntitlement: 'unchanged' };
  }
};

export async function processStripeWebhook(request: Request) {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET) {
    return createApiErrorResponse(
      503,
      'billing_webhook_unconfigured',
      'Stripe webhook is not configured.'
    );
  }

  const signature = request.headers.get('stripe-signature');
  if (!signature) {
    return createApiErrorResponse(400, 'billing_webhook_invalid', 'Stripe webhook signature is missing.');
  }

  let event: Stripe.Event;
  let stripe: Stripe;
  try {
    stripe = createStripeClient();
    event = stripe.webhooks.constructEvent(
      await request.text(),
      signature,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (error) {
    console.error('Invalid Stripe webhook signature:', error);
    // A rotated or mismatched signing secret rejects every delivery as 400; Stripe only retries quietly.
    scheduleOperationalErrorReport({
      source: 'webhook',
      code: 'stripe_webhook_signature_invalid',
      status: 400,
      route: '/api/billing/webhook',
      message: 'Stripe webhook signature verification failed. Check STRIPE_WEBHOOK_SECRET against the Stripe endpoint.',
    });
    return createApiErrorResponse(400, 'billing_webhook_invalid', 'Stripe webhook signature is invalid.');
  }

  try {
    const context = await getBillingEventContext(event, stripe);
    const isChargeEvent = CHARGE_EVENT_TYPES.has(event.type);
    const decision = await beginBillingEvent({
      eventId: event.id,
      eventCreated: event.created,
      eventType: event.type,
      ...context,
      // A refund or dispute is not subscription state, so it must not take part
      // in the ledger's subscription ordering (which would mark it stale). Its
      // subscription is recorded when the event finishes.
      subscriptionId: isChargeEvent ? null : context.subscriptionId,
    });
    if (decision === 'pending') {
      throw new Error('A prior delivery of this Stripe event is still processing.');
    }
    if (decision === 'duplicate' || decision === 'stale') {
      return createNoStoreJsonResponse({ received: true, decision });
    }
    const classification = {
      billingPurpose: context.billingPurpose,
      billingOffering: context.billingOffering,
      classificationReason: context.classificationReason,
      subscriptionId: context.subscriptionId,
    };

    try {
      if (context.billingPurpose === 'unmatched') {
        if (context.claimsCardforgePurpose) {
          // The object says it is a CardForge payment but no configured plan
          // price matched it. Never drop a paid event silently: keep it failed
          // for the Owner and let Stripe retry once the catalog is fixed.
          throw new Error(`Needs attention: this payment is marked as a CardForge ${event.type} but matched no configured plan price. ${context.classificationReason ?? ''} Check the plan price catalog; Stripe will retry.`.trim());
        }
        await finishBillingEvent({ eventId: event.id, status: 'ignored', classification });
        return createNoStoreJsonResponse({
          received: true,
          decision,
          billingPurpose: 'unmatched',
        });
      }

      const result = await handleStripeEvent(event, context, stripe);
      const ignored = result.resultingEntitlement === BILLING_ATTENTION_OUTCOMES.accountMissing;
      await finishBillingEvent({
        eventId: event.id,
        status: ignored ? 'ignored' : 'processed',
        resultingEntitlement: result.resultingEntitlement,
        failureMessage: result.note ?? null,
        classification,
      });
      return createNoStoreJsonResponse({
        received: true,
        decision,
        billingPurpose: context.billingPurpose,
        resultingEntitlement: result.resultingEntitlement,
      });
    } catch (processingError) {
      await finishBillingEvent({
        eventId: event.id,
        status: 'failed',
        failureMessage: processingError instanceof Error ? processingError.message : 'Unknown processing failure',
        classification,
      });
      throw processingError;
    }
  } catch (error) {
    console.error('Failed to process Stripe webhook:', error);
    return createApiErrorResponse(500, 'billing_webhook_invalid', 'Unable to process Stripe webhook.');
  }
}
