import 'server-only';

import type { PaidPlanKey, PlanPriceLink, StripeMode } from '@/features/billing/lib/planCatalog';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';

type LinkRow = {
  plan_key: PaidPlanKey;
  stripe_mode: StripeMode;
  stripe_price_id: string;
  is_active: boolean;
  sort_order: number | null;
};

/**
 * Reads owner-chosen plan links. Never throws: a missing table or database
 * returns no links, so billing falls back to the env price IDs it uses today.
 */
export const getPlanPriceLinks = async (mode: StripeMode | null): Promise<PlanPriceLink[]> => {
  if (!mode) return [];
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('cardforge_plan_price_links')
    .select('plan_key,stripe_mode,stripe_price_id,is_active,sort_order')
    .eq('stripe_mode', mode);
  if (error) {
    if ((error as { code?: string }).code !== 'PGRST205') console.error('Failed to load plan price links:', error);
    return [];
  }
  return ((data ?? []) as LinkRow[]).map((row) => ({
    planKey: row.plan_key,
    stripeMode: row.stripe_mode,
    stripePriceId: row.stripe_price_id,
    isActive: row.is_active,
    sortOrder: row.sort_order ?? 0,
  }));
};
