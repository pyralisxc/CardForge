import {
  readBillingEnvironment,
  getBillingConfigStatus,
  type BillingConfigStatus,
  type ProductAccessOffering,
} from '@/features/billing/lib/billing';
import type { BillingPriceConfiguration } from '@/features/billing/lib/billingPurpose';
import {
  resolvePlanPrices,
  stripeModeFromSecretKey,
  type ResolvedPlanPrices,
} from '@/features/billing/lib/planCatalog';
import { getPlanPriceLinks } from '@/features/billing/server/planPriceLinkStore';

/** Owner-linked price per plan for this Stripe mode, falling back to env IDs. */
export const getResolvedPlanPrices = async (): Promise<ResolvedPlanPrices> => {
  const mode = stripeModeFromSecretKey(process.env.STRIPE_SECRET_KEY);
  return resolvePlanPrices({
    links: await getPlanPriceLinks(mode),
    env: {
      STRIPE_CREATOR_PASS_PRICE_ID: process.env.STRIPE_CREATOR_PASS_PRICE_ID,
      STRIPE_DESIGNER_PASS_PRICE_ID: process.env.STRIPE_DESIGNER_PASS_PRICE_ID,
    },
    mode,
  });
};

/** Price configuration for the billing classifier, covering linked and retired prices. */
export const getProductAccessPriceConfiguration = async (): Promise<
  Pick<BillingPriceConfiguration,
    'creatorPassPriceId' | 'designerPassPriceId' | 'creatorPassAcceptedPriceIds' | 'designerPassAcceptedPriceIds'>
> => {
  const resolved = await getResolvedPlanPrices();
  return {
    creatorPassPriceId: resolved.current.creator,
    designerPassPriceId: resolved.current.designer,
    creatorPassAcceptedPriceIds: resolved.accepted.creator,
    designerPassAcceptedPriceIds: resolved.accepted.designer,
  };
};

export const getProductAccessPriceId = async (offering: ProductAccessOffering): Promise<string | null> => {
  const resolved = await getResolvedPlanPrices();
  return offering === 'designer_pass' ? resolved.current.designer : resolved.current.creator;
};

/** getBillingConfigStatus, but with the owner-linked plan prices in place of env. */
export const getBillingConfigStatusWithCatalog = async (): Promise<BillingConfigStatus> => {
  const resolved = await getResolvedPlanPrices();
  return getBillingConfigStatus({
    ...readBillingEnvironment(),
    STRIPE_CREATOR_PASS_PRICE_ID: resolved.current.creator ?? undefined,
    STRIPE_DESIGNER_PASS_PRICE_ID: resolved.current.designer ?? undefined,
  });
};
