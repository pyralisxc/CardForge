import { revalidatePath } from 'next/cache';

import {
  getPlanAdminSnapshot,
  linkPlanPrice,
  PlanCatalogAdminError,
  unlinkPlanPrice,
} from '@/features/billing/server/planCatalogAdmin';
import { createStripeClient } from '@/features/billing/server/stripeClient';
import { getCurrentOwnerAccess, recordOwnerActivity } from '@/features/owner/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';

export const dynamic = 'force-dynamic';

const isPlanKey = (value: unknown): value is 'creator' | 'designer' => value === 'creator' || value === 'designer';

const failure = (error: unknown, fallback: string) => {
  if (error instanceof PlanCatalogAdminError) {
    return createApiErrorResponse(error.status, 'plan_prices_failed', error.message);
  }
  console.error(fallback, error);
  return createApiErrorResponse(500, 'plan_prices_failed', fallback);
};

const readBody = async (request: Request): Promise<Record<string, unknown>> => {
  const body = await request.json().catch(() => null) as unknown;
  return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
};

export async function GET() {
  const owner = await getCurrentOwnerAccess();
  if (!owner.isOwner) return createApiErrorResponse(403, 'owner_access_required', 'Owner access is required.');
  try {
    const stripe = process.env.STRIPE_SECRET_KEY ? createStripeClient() : null;
    return createNoStoreJsonResponse(await getPlanAdminSnapshot(stripe));
  } catch (error) {
    return failure(error, 'Unable to load plan prices.');
  }
}

export async function PUT(request: Request) {
  const owner = await getCurrentOwnerAccess();
  if (!owner.isOwner) return createApiErrorResponse(403, 'owner_access_required', 'Owner access is required.');
  try {
    const { planKey, priceId } = await readBody(request);
    if (!isPlanKey(planKey) || typeof priceId !== 'string') {
      return createApiErrorResponse(400, 'plan_prices_failed', 'Choose a plan and a Stripe price.');
    }
    await linkPlanPrice({ stripe: createStripeClient(), planKey, priceId, linkedBy: owner.userId ?? 'owner' });
    for (const path of ['/', '/plans', '/sign-up', '/account']) revalidatePath(path);
    await recordOwnerActivity({
      actorUserId: owner.userId ?? 'owner',
      actorEmail: owner.email,
      action: 'billing.plan_price.link',
      targetType: 'plan_price',
      targetId: planKey,
      summary: `Linked ${planKey} plan to Stripe price ${priceId}.`,
      metadata: { planKey, priceId },
    });
    return createNoStoreJsonResponse({ ok: true });
  } catch (error) {
    return failure(error, 'Unable to save the plan price.');
  }
}

export async function DELETE(request: Request) {
  const owner = await getCurrentOwnerAccess();
  if (!owner.isOwner) return createApiErrorResponse(403, 'owner_access_required', 'Owner access is required.');
  try {
    const { planKey } = await readBody(request);
    if (!isPlanKey(planKey)) return createApiErrorResponse(400, 'plan_prices_failed', 'Choose a plan.');
    await unlinkPlanPrice(planKey);
    for (const path of ['/', '/plans', '/sign-up', '/account']) revalidatePath(path);
    await recordOwnerActivity({
      actorUserId: owner.userId ?? 'owner',
      actorEmail: owner.email,
      action: 'billing.plan_price.unlink',
      targetType: 'plan_price',
      targetId: planKey,
      summary: `Removed the owner-linked price for the ${planKey} plan.`,
      metadata: { planKey },
    });
    return createNoStoreJsonResponse({ ok: true });
  } catch (error) {
    return failure(error, 'Unable to remove the plan price link.');
  }
}
