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
 * Reads owner-chosen plan links. A missing table or database returns no links,
 * so billing falls back to the env price IDs. Any other read failure returns no
 * links for presentation, but throws when `strict`: deciding what a paid
 * subscription is worth must never treat an unreadable catalog as "no plan".
 */
export const getPlanPriceLinks = async (
  mode: StripeMode | null,
  { strict = false }: { strict?: boolean } = {},
): Promise<PlanPriceLink[]> => {
  if (!mode) return [];
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('cardforge_plan_price_links')
    .select('plan_key,stripe_mode,stripe_price_id,is_active,sort_order')
    .eq('stripe_mode', mode);
  if (error) {
    if ((error as { code?: string }).code === 'PGRST205') return [];
    console.error('Failed to load plan price links:', error);
    if (strict) throw new Error('The plan price catalog could not be read.');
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
