import { describe, expect, it } from 'vitest';

import {
  planForPriceId,
  resolvePlanPrices,
  stripeModeFromSecretKey,
  toBillingPriceConfiguration,
  type PlanPriceLink,
} from '@/features/billing/lib/planCatalog';

const env = { STRIPE_CREATOR_PASS_PRICE_ID: 'price_envC', STRIPE_DESIGNER_PASS_PRICE_ID: 'price_envD' };
const link = (over: Partial<PlanPriceLink>): PlanPriceLink => ({
  planKey: 'creator', stripeMode: 'test', stripePriceId: 'price_new', isActive: true, ...over,
});

describe('plan catalog resolution', () => {
  it('falls back to env prices when nothing is linked', () => {
    const resolved = resolvePlanPrices({ links: [], env, mode: 'test' });
    expect(resolved.current).toEqual({ creator: 'price_envC', designer: 'price_envD' });
    expect(resolved.source.creator).toBe('env');
  });

  it('prefers the active link and keeps env and retired prices accepted', () => {
    const resolved = resolvePlanPrices({
      links: [link({}), link({ stripePriceId: 'price_old', isActive: false })],
      env,
      mode: 'test',
    });
    expect(resolved.current.creator).toBe('price_new');
    expect(resolved.source.creator).toBe('link');
    expect(resolved.accepted.creator).toEqual(['price_new', 'price_envC', 'price_old']);
    expect(planForPriceId(resolved, 'price_old')).toBe('creator');
    expect(toBillingPriceConfiguration(resolved).creatorPassPriceId).toBe('price_new');
  });

  it('ignores links from the other Stripe mode', () => {
    const resolved = resolvePlanPrices({ links: [link({ stripeMode: 'live' })], env, mode: 'test' });
    expect(resolved.current.creator).toBe('price_envC');
  });

  it('uses env only when the Stripe mode is unknown', () => {
    const resolved = resolvePlanPrices({ links: [link({})], env, mode: null });
    expect(resolved.source.designer).toBe('env');
    expect(resolved.current.creator).toBe('price_envC');
  });

  it('returns no plan for unknown or shared prices', () => {
    const resolved = resolvePlanPrices({
      links: [link({ planKey: 'designer', stripePriceId: 'price_shared' }), link({ stripePriceId: 'price_shared' })],
      env,
      mode: 'test',
    });
    expect(planForPriceId(resolved, 'price_shared')).toBeNull();
    expect(planForPriceId(resolved, 'price_none')).toBeNull();
  });

  it('reads the mode from the key prefix', () => {
    expect(stripeModeFromSecretKey('sk_test_abc')).toBe('test');
    expect(stripeModeFromSecretKey('rk_live_abc')).toBe('live');
    expect(stripeModeFromSecretKey('nope')).toBeNull();
    expect(stripeModeFromSecretKey(undefined)).toBeNull();
  });
});

import { classifyBillingPurpose } from '@/features/billing/lib/billingPurpose';

describe('classifier with linked and retired prices', () => {
  const metadata = { billingPurpose: 'product_access', billingOffering: 'creator_pass' };
  const classify = (priceId: string, prices: Parameters<typeof classifyBillingPurpose>[0]['prices']) =>
    classifyBillingPurpose({ metadata, mode: 'subscription', priceIds: [priceId], prices });

  it('accepts a retired price for its plan', () => {
    const prices = { creatorPassPriceId: 'price_new', creatorPassAcceptedPriceIds: ['price_new', 'price_old'] };
    expect(classify('price_old', prices).offering).toBe('creator_pass');
    expect(classify('price_other', prices).accepted).toBe(false);
  });

  it('rejects a price claimed by both plans', () => {
    const prices = { creatorPassAcceptedPriceIds: ['price_x'], designerPassAcceptedPriceIds: ['price_x'] };
    expect(classify('price_x', prices).accepted).toBe(false);
  });
});

import { buildPlanHealth, type CatalogPrice } from '@/features/billing/lib/planCatalog';

describe('plan health', () => {
  const price = (over: Partial<CatalogPrice>): CatalogPrice => ({
    priceId: 'price_a', productId: 'prod_a', productName: 'A', productActive: true, amountCents: 899,
    currency: 'usd', interval: 'month', intervalCount: 1, lookupKey: null, nickname: null, ...over,
  });
  const resolve = (creator: string | null, designer: string | null) => resolvePlanPrices({
    links: [], mode: 'test',
    env: { STRIPE_CREATOR_PASS_PRICE_ID: creator, STRIPE_DESIGNER_PASS_PRICE_ID: designer },
  });

  it('is clean for two distinct active prices', () => {
    const issues = buildPlanHealth({
      resolved: resolve('price_a', 'price_b'),
      catalog: [price({}), price({ priceId: 'price_b' })],
      catalogLoaded: true,
    });
    expect(issues).toEqual([]);
  });

  it('flags a missing price, a price not in the catalog, and a shared price', () => {
    expect(buildPlanHealth({ resolved: resolve(null, 'price_b'), catalog: [], catalogLoaded: false })[0].planKey).toBe('creator');
    const gone = buildPlanHealth({ resolved: resolve('price_a', 'price_b'), catalog: [price({ priceId: 'price_b' })], catalogLoaded: true });
    expect(gone.map((issue) => issue.planKey)).toEqual(['creator']);
    const shared = buildPlanHealth({ resolved: resolve('price_a', 'price_a'), catalog: [price({})], catalogLoaded: true });
    expect(shared.some((issue) => issue.message.includes('same price'))).toBe(true);
  });

  it('warns on mixed currencies and archived products', () => {
    const issues = buildPlanHealth({
      resolved: resolve('price_a', 'price_b'),
      catalog: [price({ productActive: false }), price({ priceId: 'price_b', currency: 'eur' })],
      catalogLoaded: true,
    });
    expect(issues.map((issue) => issue.severity)).toEqual(['warning', 'warning']);
  });
});
