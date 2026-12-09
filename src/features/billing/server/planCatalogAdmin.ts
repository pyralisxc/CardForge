import type Stripe from 'stripe';

import {
  buildPlanHealth,
  stripeModeFromSecretKey,
  type CatalogPrice,
  type PaidPlanKey,
  type PlanHealthIssue,
  type StripeMode,
} from '@/features/billing/lib/planCatalog';
import { getResolvedPlanPrices } from '@/features/billing/server/planCatalogServer';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';

export class PlanCatalogAdminError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export interface PlanAdminSnapshot {
  mode: StripeMode | null;
  plans: Array<{
    planKey: PaidPlanKey;
    priceId: string | null;
    source: 'link' | 'env' | 'none';
    retiredPriceIds: string[];
  }>;
  catalog: CatalogPrice[];
  catalogError: string | null;
  health: PlanHealthIssue[];
}

const MAX_PAGES = 3;

const toCatalogPrice = (price: Stripe.Price): CatalogPrice | null => {
  const product = price.product;
  if (!price.recurring || typeof product === 'string' || product.deleted) return null;
  return {
    priceId: price.id,
    productId: product.id,
    productName: product.name,
    productActive: product.active,
    amountCents: price.unit_amount,
    currency: price.currency,
    interval: price.recurring.interval,
    intervalCount: price.recurring.interval_count,
    lookupKey: price.lookup_key,
    nickname: price.nickname,
  };
};

/** Active recurring prices on the connected Stripe account (read-only, first 300). */
export const listStripeCatalog = async (stripe: Stripe): Promise<CatalogPrice[]> => {
  const catalog: CatalogPrice[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await stripe.prices.list({
      active: true,
      type: 'recurring',
      limit: 100,
      expand: ['data.product'],
      starting_after: startingAfter,
    });
    for (const price of result.data) {
      const mapped = toCatalogPrice(price);
      if (mapped) catalog.push(mapped);
    }
    if (!result.has_more || result.data.length === 0) break;
    startingAfter = result.data.at(-1)?.id;
  }
  return catalog;
};

export const getPlanAdminSnapshot = async (stripe: Stripe | null): Promise<PlanAdminSnapshot> => {
  const mode = stripeModeFromSecretKey(process.env.STRIPE_SECRET_KEY);
  const resolved = await getResolvedPlanPrices();
  let catalog: CatalogPrice[] = [];
  let catalogError: string | null = null;
  if (stripe) {
    try {
      catalog = await listStripeCatalog(stripe);
    } catch (error) {
      console.error('Failed to list the Stripe price catalog:', error);
      catalogError = 'Stripe prices could not be loaded. Try again in a moment.';
    }
  } else {
    catalogError = 'Stripe is not configured.';
  }
  const plans = (['creator', 'designer'] as const).map((planKey) => ({
    planKey,
    priceId: resolved.current[planKey],
    source: resolved.source[planKey],
    retiredPriceIds: resolved.accepted[planKey].filter((id) => id !== resolved.current[planKey]),
  }));
  return {
    mode,
    plans,
    catalog,
    catalogError,
    health: buildPlanHealth({ resolved, catalog, catalogLoaded: !catalogError }),
  };
};

export const linkPlanPrice = async ({
  stripe,
  planKey,
  priceId,
  linkedBy,
}: {
  stripe: Stripe;
  planKey: PaidPlanKey;
  priceId: string;
  linkedBy: string;
}): Promise<void> => {
  const mode = stripeModeFromSecretKey(process.env.STRIPE_SECRET_KEY);
  if (!mode) throw new PlanCatalogAdminError('The Stripe key does not name a test or live mode.', 503);
  if (!/^price_[A-Za-z0-9]+$/.test(priceId)) throw new PlanCatalogAdminError('Choose a Stripe price.', 400);
  let price: Stripe.Price;
  try {
    price = await stripe.prices.retrieve(priceId, { expand: ['product'] });
  } catch {
    throw new PlanCatalogAdminError('That price was not found in this Stripe mode.', 404);
  }
  const catalogPrice = toCatalogPrice(price);
  if (!price.active || !catalogPrice) {
    throw new PlanCatalogAdminError('Choose an active recurring price.', 400);
  }
  if (price.livemode !== (mode === 'live')) {
    throw new PlanCatalogAdminError('That price belongs to the other Stripe mode.', 400);
  }
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new PlanCatalogAdminError('Plan storage is not configured.', 503);
  const { error } = await supabase.rpc('cardforge_link_plan_price', {
    p_plan_key: planKey,
    p_stripe_mode: mode,
    p_price_id: priceId,
    p_lookup_key: price.lookup_key,
    p_linked_by: linkedBy,
  });
  if (error) {
    if (String((error as { message?: string }).message).includes('price_claimed_by_other_plan')) {
      throw new PlanCatalogAdminError('That price is already used by another plan.', 409);
    }
    console.error('Failed to link plan price:', error);
    throw new PlanCatalogAdminError('Unable to save the plan price.', 500);
  }
};

export const unlinkPlanPrice = async (planKey: PaidPlanKey): Promise<void> => {
  const mode = stripeModeFromSecretKey(process.env.STRIPE_SECRET_KEY);
  if (!mode) throw new PlanCatalogAdminError('The Stripe key does not name a test or live mode.', 503);
  const supabase = getSupabaseServerClient();
  if (!supabase) throw new PlanCatalogAdminError('Plan storage is not configured.', 503);
  const { error } = await supabase.rpc('cardforge_unlink_plan_price', { p_plan_key: planKey, p_stripe_mode: mode });
  if (error) {
    console.error('Failed to unlink plan price:', error);
    throw new PlanCatalogAdminError('Unable to remove the plan price link.', 500);
  }
};
