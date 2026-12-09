import Stripe from 'stripe';

/**
 * The one place a Stripe SDK client is constructed. Callers pass an explicit key
 * only when they already hold one (price and revenue reads); otherwise the
 * configured secret is used. Throws when no key is available.
 */
export const createStripeClient = (
  secretKey: string | undefined = process.env.STRIPE_SECRET_KEY,
  config?: Stripe.StripeConfig,
): Stripe => {
  if (!secretKey) throw new Error('Stripe is not configured.');
  return config ? new Stripe(secretKey, config) : new Stripe(secretKey);
};
