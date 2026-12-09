import { verifyWebhook } from '@clerk/backend/webhooks';

import { cleanupDeletedClerkUser } from './deletedAccountCleanup';

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Clerk `user.deleted` webhook. Signature is verified before anything else. */
export const processClerkWebhook = async (request: Request): Promise<Response> => {
  const signingSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  if (!signingSecret) return json({ error: 'Clerk webhook is not configured.' }, 503);

  let event: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    event = await verifyWebhook(request, { signingSecret });
  } catch {
    return json({ error: 'Invalid webhook signature.' }, 400);
  }

  if (event.type !== 'user.deleted') return json({ received: true, ignored: event.type }, 200);
  const userId = event.data.id;
  if (!userId) return json({ received: true, ignored: 'no_user_id' }, 200);

  try {
    const result = await cleanupDeletedClerkUser(userId);
    return json({ received: true, ...result }, 200);
  } catch (error) {
    console.error('Clerk user.deleted cleanup failed:', error);
    return json({ error: 'Cleanup failed; Clerk will retry.' }, 500);
  }
};
