import type Stripe from 'stripe';

import type { PaidPlan } from '@/domain/entitlements';
import { readOwnerCommercialPlan, strongestCommercialPlan } from '@/domain/entitlements/commercialPlan';
import { getSafeLocalReturnPath } from '@/infrastructure/auth/clerk';
import { getConfiguredPublicAppUrl } from '@/infrastructure/http/publicUrl';

export type BillingEnvironment = Partial<Record<
  | 'STRIPE_SECRET_KEY'
  | 'STRIPE_CREATOR_PASS_PRICE_ID'
  | 'STRIPE_DESIGNER_PASS_PRICE_ID'
  | 'STRIPE_SUPPORT_MONTHLY_1_PRICE_ID'
  | 'STRIPE_SUPPORT_MONTHLY_5_PRICE_ID'
  | 'STRIPE_SUPPORT_MONTHLY_10_PRICE_ID'
  | 'STRIPE_SUPPORT_MONTHLY_20_PRICE_ID'
  | 'STRIPE_SUPPORT_CURRENCY'
  | 'STRIPE_SUPPORT_PORTAL_URL'
  | 'STRIPE_WEBHOOK_SECRET'
  | 'NEXT_PUBLIC_APP_URL'
  | 'VERCEL_PROJECT_PRODUCTION_URL'
  | 'VERCEL_URL',
  string
>>;

export interface BillingConfigStatus {
  designerPassConfigured: boolean;
  productAccessConfigured: boolean;
  supportOneTimeConfigured: boolean;
  supportMonthlyConfigured: boolean;
  supportConfigured: boolean;
  webhookConfigured: boolean;
  missingProductAccess: string[];
  missingDesignerPass: string[];
  missingSupport: string[];
}

export interface BuildProductAccessCheckoutSessionParamsInput {
  appUrl: string;
  /** The account's existing Stripe customer, when one is already trusted. */
  customerId?: string | null;
  email?: string | null;
  offering?: ProductAccessOffering;
  priceId: string;
  returnTo?: string;
  userId: string;
}

export type ProductAccessOffering = 'creator_pass' | 'designer_pass';

export type CreatorSupportOffering = 'support_one_time' | 'support_monthly';
export type SupportMonthlyAmountCents = 100 | 500 | 1000 | 2000;

export const SUPPORT_MONTHLY_AMOUNTS_CENTS: readonly SupportMonthlyAmountCents[] = [
  100,
  500,
  1000,
  2000,
];
export const SUPPORT_ONE_TIME_MINIMUM_CENTS = 100;
export const SUPPORT_ONE_TIME_MAXIMUM_CENTS = 100_000;
export const SUPPORT_ONE_TIME_PRESET_CENTS = 500;

export interface CreatorSupportOfferConfiguration {
  currency: string;
  monthlyPriceIds: Record<SupportMonthlyAmountCents, string>;
  oneTimeMaximumCents: typeof SUPPORT_ONE_TIME_MAXIMUM_CENTS;
  oneTimeMinimumCents: typeof SUPPORT_ONE_TIME_MINIMUM_CENTS;
  oneTimePresetCents: typeof SUPPORT_ONE_TIME_PRESET_CENTS;
  portalUrl: string;
}

export interface BuildCreatorSupportCheckoutSessionParamsInput {
  appUrl: string;
  amountCents: number;
  currency: string;
  email?: string | null;
  offering: CreatorSupportOffering;
  priceId?: string;
  userId?: string | null;
}

export interface BuildBillingPortalSessionParamsInput {
  appUrl: string;
  customerId: string;
  returnTo?: string;
}

export interface BuildStripePaidAccessMetadataInput {
  existingMetadata?: Record<string, unknown>;
  paidPlan?: PaidPlan;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  stripeCheckoutSessionId?: string | null;
  /** Set while the subscription is past_due: paid access ends at this instant unless payment recovers. */
  stripeGraceEndsAt?: string | null;
}

export class BillingGrantConfirmationRequiredError extends Error {
  constructor() {
    super('Confirm this account\'s extra access grant in Owner People before reconciling billing. Its older owner and Stripe plan records have ambiguous provenance.');
  }
}

export const readBillingEnvironment = (env?: BillingEnvironment): BillingEnvironment => env ?? {
  STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
  STRIPE_CREATOR_PASS_PRICE_ID: process.env.STRIPE_CREATOR_PASS_PRICE_ID,
  STRIPE_DESIGNER_PASS_PRICE_ID: process.env.STRIPE_DESIGNER_PASS_PRICE_ID,
  STRIPE_SUPPORT_MONTHLY_1_PRICE_ID: process.env.STRIPE_SUPPORT_MONTHLY_1_PRICE_ID,
  STRIPE_SUPPORT_MONTHLY_5_PRICE_ID: process.env.STRIPE_SUPPORT_MONTHLY_5_PRICE_ID,
  STRIPE_SUPPORT_MONTHLY_10_PRICE_ID: process.env.STRIPE_SUPPORT_MONTHLY_10_PRICE_ID,
  STRIPE_SUPPORT_MONTHLY_20_PRICE_ID: process.env.STRIPE_SUPPORT_MONTHLY_20_PRICE_ID,
  STRIPE_SUPPORT_CURRENCY: process.env.STRIPE_SUPPORT_CURRENCY,
  STRIPE_SUPPORT_PORTAL_URL: process.env.STRIPE_SUPPORT_PORTAL_URL,
  STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  VERCEL_URL: process.env.VERCEL_URL,
};

export const getBillingConfigStatus = (env?: BillingEnvironment): BillingConfigStatus => {
  const source = readBillingEnvironment(env);
  const appUrl = getConfiguredPublicAppUrl(source);
  const sharedValues: Array<[string, string | undefined]> = [
    ['STRIPE_SECRET_KEY', source.STRIPE_SECRET_KEY],
    ['NEXT_PUBLIC_APP_URL', appUrl ?? undefined],
  ];
  const missingProductAccess = [
    ['STRIPE_CREATOR_PASS_PRICE_ID', source.STRIPE_CREATOR_PASS_PRICE_ID] as [string, string | undefined],
    ...sharedValues,
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);
  const missingDesignerPass = [
    ['STRIPE_DESIGNER_PASS_PRICE_ID', source.STRIPE_DESIGNER_PASS_PRICE_ID] as [string, string | undefined],
    ...sharedValues,
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (
    source.STRIPE_DESIGNER_PASS_PRICE_ID
    && source.STRIPE_DESIGNER_PASS_PRICE_ID === source.STRIPE_CREATOR_PASS_PRICE_ID
  ) {
    missingDesignerPass.push('STRIPE_DESIGNER_PASS_PRICE_ID_DISTINCT');
  }
  const supportValues: Array<[string, string | undefined]> = [
    ['STRIPE_SUPPORT_MONTHLY_1_PRICE_ID', source.STRIPE_SUPPORT_MONTHLY_1_PRICE_ID],
    ['STRIPE_SUPPORT_MONTHLY_5_PRICE_ID', source.STRIPE_SUPPORT_MONTHLY_5_PRICE_ID],
    ['STRIPE_SUPPORT_MONTHLY_10_PRICE_ID', source.STRIPE_SUPPORT_MONTHLY_10_PRICE_ID],
    ['STRIPE_SUPPORT_MONTHLY_20_PRICE_ID', source.STRIPE_SUPPORT_MONTHLY_20_PRICE_ID],
    ['STRIPE_SUPPORT_CURRENCY', source.STRIPE_SUPPORT_CURRENCY],
    ['STRIPE_SUPPORT_PORTAL_URL', source.STRIPE_SUPPORT_PORTAL_URL],
    ...sharedValues,
  ];
  const missingSupport = supportValues
    .filter(([, value]) => !value)
    .map(([key]) => key);
  const supportOneTimeConfigured = Boolean(
    source.STRIPE_SECRET_KEY
      && normalizeCurrency(source.STRIPE_SUPPORT_CURRENCY)
      && appUrl,
  );
  const supportMonthlyConfigured = Boolean(
    source.STRIPE_SECRET_KEY
      && source.STRIPE_SUPPORT_MONTHLY_1_PRICE_ID
      && source.STRIPE_SUPPORT_MONTHLY_5_PRICE_ID
      && source.STRIPE_SUPPORT_MONTHLY_10_PRICE_ID
      && source.STRIPE_SUPPORT_MONTHLY_20_PRICE_ID
      && normalizeCurrency(source.STRIPE_SUPPORT_CURRENCY)
      && normalizeHttpsUrl(source.STRIPE_SUPPORT_PORTAL_URL)
      && appUrl,
  );

  return {
    designerPassConfigured: missingDesignerPass.length === 0,
    productAccessConfigured: missingProductAccess.length === 0,
    supportOneTimeConfigured,
    supportMonthlyConfigured,
    supportConfigured: supportOneTimeConfigured && supportMonthlyConfigured,
    webhookConfigured: Boolean(source.STRIPE_WEBHOOK_SECRET),
    missingProductAccess,
    missingDesignerPass,
    missingSupport,
  };
};

export const normalizeProductAccessOffering = (value: unknown): ProductAccessOffering | null => (
  value === 'creator_pass' || value === 'designer_pass' ? value : null
);

export const getPaidPlanForProductAccessOffering = (
  offering: ProductAccessOffering,
): PaidPlan => offering === 'designer_pass' ? 'designer' : 'creator';

const normalizeCurrency = (value: string | undefined): string | null => {
  const normalized = value?.trim().toLowerCase() ?? '';
  return /^[a-z]{3}$/.test(normalized) ? normalized : null;
};

const normalizeHttpsUrl = (value: string | undefined): string | null => {
  try {
    const parsed = new URL(value ?? '');
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
};

export const getCreatorSupportOfferConfiguration = (
  env?: BillingEnvironment,
): CreatorSupportOfferConfiguration | null => {
  const source = readBillingEnvironment(env);
  const currency = normalizeCurrency(source.STRIPE_SUPPORT_CURRENCY);
  const portalUrl = normalizeHttpsUrl(source.STRIPE_SUPPORT_PORTAL_URL);
  if (
    !source.STRIPE_SECRET_KEY
    || !getConfiguredPublicAppUrl(source)
    || !source.STRIPE_SUPPORT_MONTHLY_1_PRICE_ID
    || !source.STRIPE_SUPPORT_MONTHLY_5_PRICE_ID
    || !source.STRIPE_SUPPORT_MONTHLY_10_PRICE_ID
    || !source.STRIPE_SUPPORT_MONTHLY_20_PRICE_ID
    || !currency
    || !portalUrl
  ) return null;

  return {
    currency,
    monthlyPriceIds: {
      100: source.STRIPE_SUPPORT_MONTHLY_1_PRICE_ID,
      500: source.STRIPE_SUPPORT_MONTHLY_5_PRICE_ID,
      1000: source.STRIPE_SUPPORT_MONTHLY_10_PRICE_ID,
      2000: source.STRIPE_SUPPORT_MONTHLY_20_PRICE_ID,
    },
    oneTimeMaximumCents: SUPPORT_ONE_TIME_MAXIMUM_CENTS,
    oneTimeMinimumCents: SUPPORT_ONE_TIME_MINIMUM_CENTS,
    oneTimePresetCents: SUPPORT_ONE_TIME_PRESET_CENTS,
    portalUrl,
  };
};

export const normalizeCreatorSupportOffering = (value: unknown): CreatorSupportOffering | null => (
  value === 'support_one_time' || value === 'support_monthly' ? value : null
);

export const normalizeSupportOneTimeAmountCents = (value: unknown): number | null => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(parsed)
    && parsed >= SUPPORT_ONE_TIME_MINIMUM_CENTS
    && parsed <= SUPPORT_ONE_TIME_MAXIMUM_CENTS
    ? parsed
    : null;
};

export const normalizeSupportMonthlyAmountCents = (value: unknown): SupportMonthlyAmountCents | null => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return SUPPORT_MONTHLY_AMOUNTS_CENTS.includes(parsed as SupportMonthlyAmountCents)
    ? parsed as SupportMonthlyAmountCents
    : null;
};

export const validateCreatorSupportPrice = ({
  offering,
  amountCents,
  configured,
  price,
}: {
  offering: CreatorSupportOffering;
  amountCents: number;
  configured: CreatorSupportOfferConfiguration;
  price: {
    active?: boolean;
    currency?: string;
    id?: string;
    recurring?: { interval?: string } | null;
    unit_amount?: number | null;
  };
}): boolean => {
  if (offering === 'support_one_time') {
    return price.active === true
      && price.currency?.toLowerCase() === configured.currency
      && price.unit_amount === amountCents
      && !price.recurring
      && normalizeSupportOneTimeAmountCents(amountCents) !== null;
  }
  const monthlyAmountCents = normalizeSupportMonthlyAmountCents(amountCents);
  return price.active === true
    && monthlyAmountCents !== null
    && price.id === configured.monthlyPriceIds[monthlyAmountCents]
    && price.currency?.toLowerCase() === configured.currency
    && price.unit_amount === monthlyAmountCents
    && price.recurring?.interval === 'month';
};

export const buildProductAccessCheckoutSessionParams = ({
  appUrl,
  customerId,
  email,
  offering = 'creator_pass',
  priceId,
  returnTo,
  userId,
}: BuildProductAccessCheckoutSessionParamsInput): Stripe.Checkout.SessionCreateParams => {
  const normalizedAppUrl = appUrl.replace(/\/+$/, '');
  const safeReturnTo = getSafeLocalReturnPath(returnTo, '/account?section=profile&utility=billing');
  const createReturnUrl = (checkout: 'cancelled' | 'success') => {
    const target = new URL(safeReturnTo, `${normalizedAppUrl}/`);
    target.searchParams.set('checkout', checkout);
    if (checkout !== 'success') return target.toString();
    // The returning page confirms this exact session's plan. Stripe fills in the
    // literal placeholder, so it is appended unencoded, before any fragment.
    const hash = target.hash;
    target.hash = '';
    return `${target.toString()}&checkout_session={CHECKOUT_SESSION_ID}${hash}`;
  };
  const metadata = {
    clerkUserId: userId,
    billingPurpose: 'product_access',
    billingOffering: offering,
    checkoutReturnTo: safeReturnTo.slice(0, 500),
  };

  return {
    mode: 'subscription',
    // Stripe rejects both together. A known customer keeps one billing
    // relationship per account; email only prefills a brand-new customer.
    ...(customerId ? { customer: customerId } : { customer_email: email || undefined }),
    client_reference_id: userId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: createReturnUrl('success'),
    cancel_url: createReturnUrl('cancelled'),
    allow_promotion_codes: true,
    metadata: {
      ...metadata,
      storageModel: 'local-only',
    },
    subscription_data: {
      metadata,
    },
  };
};

export const buildCreatorSupportCheckoutSessionParams = ({
  appUrl,
  amountCents,
  currency,
  email,
  offering,
  priceId,
  userId,
}: BuildCreatorSupportCheckoutSessionParamsInput): Stripe.Checkout.SessionCreateParams => {
  const normalizedAppUrl = appUrl.replace(/\/+$/, '');
  const metadata = {
    billingPurpose: 'creator_support',
    billingOffering: offering,
    ...(offering === 'support_monthly' ? { supportTierAmountCents: String(amountCents) } : {}),
    ...(userId ? { clerkUserId: userId } : {}),
  };
  const common: Stripe.Checkout.SessionCreateParams = {
    mode: offering === 'support_one_time' ? 'payment' : 'subscription',
    customer_email: email || undefined,
    client_reference_id: userId || undefined,
    line_items: offering === 'support_one_time'
      ? [{
          price_data: {
            currency,
            unit_amount: amountCents,
            product_data: {
              name: 'Support Cameron — one time',
              description: 'Voluntary one-time support for independent CardForge Studio development. No product access.',
            },
          },
          quantity: 1,
        }]
      : [{ price: priceId!, quantity: 1 }],
    success_url: `${normalizedAppUrl}/cameron?payment=success#support`,
    cancel_url: `${normalizedAppUrl}/cameron?payment=cancelled#support`,
    metadata,
    custom_text: {
      submit: {
        message: 'Voluntary support is separate from Creator Pass and does not provide CardForge product access.',
      },
    },
  };

  if (offering === 'support_one_time') {
    return {
      ...common,
      customer_creation: 'always',
      payment_intent_data: { metadata },
    };
  }

  return {
    ...common,
    subscription_data: { metadata },
  };
};

export const buildBillingPortalSessionParams = ({
  appUrl,
  customerId,
  returnTo,
}: BuildBillingPortalSessionParamsInput): Stripe.BillingPortal.SessionCreateParams => {
  const normalizedAppUrl = appUrl.replace(/\/+$/, '');
  const safeReturnTo = getSafeLocalReturnPath(returnTo, '/account?section=profile&utility=billing');

  return {
    customer: customerId,
    return_url: new URL(safeReturnTo, `${normalizedAppUrl}/`).toString(),
  };
};

export const getStripeCustomerIdFromMetadata = (
  metadata: Record<string, unknown> | undefined
): string | null => {
  const value = metadata?.cardforgeStripeCustomerId;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const shouldRevokeStripePaidAccessForSubscription = (
  existingMetadata: Record<string, unknown>,
  subscriptionId: string,
): boolean => {
  const storedSubscriptionId = existingMetadata.cardforgeStripeSubscriptionId;
  // A canceled subscription cannot revoke a manual grant or another document
  // of billing history merely because no Stripe binding was stored.
  return storedSubscriptionId === subscriptionId;
};

export const buildStripePaidAccessMetadata = ({
  existingMetadata = {},
  paidPlan,
  stripeCustomerId,
  stripeSubscriptionId,
  stripeCheckoutSessionId,
  stripeGraceEndsAt,
}: BuildStripePaidAccessMetadataInput): Record<string, unknown> => {
  const legacyContributor = existingMetadata.cardforgeAccess === 'contributor';
  const roles = new Set(Array.isArray(existingMetadata.cardforgeAuthorityRoles)
    ? existingMetadata.cardforgeAuthorityRoles.filter((role): role is string => typeof role === 'string')
    : []);
  if (legacyContributor) roles.add('contributor');
  const stripePlan = paidPlan
    ?? (existingMetadata.cardforgeCommercialPlan === 'designer' || existingMetadata.cardforgePaidPlan === 'designer' ? 'designer' : 'creator');
  const ownerPlan = readOwnerCommercialPlan(existingMetadata);
  if (ownerPlan === null) throw new BillingGrantConfirmationRequiredError();
  const commercialPlan = strongestCommercialPlan(ownerPlan, stripePlan);
  return {
    ...existingMetadata,
    // Keep the legacy projection readable while no longer allowing a Stripe
    // event to erase Contributor authority.
    cardforgeAccess: legacyContributor ? 'contributor' : 'paid',
    cardforgeAuthorityRoles: [...roles],
    cardforgeCommercialPlan: commercialPlan,
    cardforgeOwnerCommercialPlan: ownerPlan,
    cardforgePaidPlan: stripePlan,
    cardforgeAccessExpiresAt: null,
    cardforgeStripeCustomerId: stripeCustomerId ?? existingMetadata.cardforgeStripeCustomerId ?? null,
    cardforgeStripeSubscriptionId: stripeSubscriptionId ?? existingMetadata.cardforgeStripeSubscriptionId ?? null,
    cardforgeStripeCheckoutSessionId: stripeCheckoutSessionId ?? existingMetadata.cardforgeStripeCheckoutSessionId ?? null,
    cardforgeStripeGraceEndsAt: stripeGraceEndsAt ?? null,
    cardforgeStripeAccessUpdatedAt: new Date().toISOString(),
  };
};

export const buildStripeRevokedAccessMetadata = (
  existingMetadata: Record<string, unknown> = {}
): Record<string, unknown> => {
  const ownerPlan = readOwnerCommercialPlan(existingMetadata);
  if (ownerPlan === null) throw new BillingGrantConfirmationRequiredError();
  const nextMetadata = {
    ...existingMetadata,
    cardforgeAccess: existingMetadata.cardforgeAccess === 'paid'
      ? (Array.isArray(existingMetadata.cardforgeAuthorityRoles) && existingMetadata.cardforgeAuthorityRoles.includes('contributor') ? 'contributor' : ownerPlan === 'free' ? 'free' : 'paid')
      : existingMetadata.cardforgeAccess,
    cardforgeAccessExpiresAt: null,
    cardforgeCommercialPlan: ownerPlan,
    cardforgeOwnerCommercialPlan: ownerPlan,
    cardforgePaidPlan: null,
    cardforgeStripeGraceEndsAt: null,
    cardforgeStripeAccessUpdatedAt: new Date().toISOString(),
  };

  return nextMetadata;
};

export const shouldGrantAccessForStripeSubscriptionStatus = (status: string | null | undefined): boolean =>
  status === 'active' || status === 'trialing';

export const shouldRevokeAccessForStripeSubscriptionStatus = (status: string | null | undefined): boolean =>
  status === 'canceled' || status === 'incomplete_expired' || status === 'unpaid';

/**
 * How long a past_due plan keeps paid access while Stripe retries the renewal.
 * Stripe's recommended Smart Retries policy retries for up to two weeks, so the
 * grace ends when Stripe's own retries normally stop. After it, the account is
 * Free until payment recovers, even if Stripe is set to leave the subscription
 * past_due rather than cancel it.
 */
export const PAST_DUE_GRACE_DAYS = 14;
const PAST_DUE_GRACE_MS = PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000;

/**
 * When a past_due subscription's paid access ends. A renewal fails at the start
 * of the new billing period, so the grace runs from that period start. Null for
 * any other status, or when Stripe gave no period start to measure from.
 */
export const getPastDueGraceEndsAt = (subscription: {
  status?: string | null;
  items?: { data?: Array<{ current_period_start?: number | null }> };
}): Date | null => {
  if (subscription.status !== 'past_due') return null;
  const starts = (subscription.items?.data ?? [])
    .map((item) => item.current_period_start)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  if (starts.length === 0) return null;
  return new Date(Math.min(...starts) * 1000 + PAST_DUE_GRACE_MS);
};
