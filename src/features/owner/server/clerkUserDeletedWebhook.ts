import { verifyWebhook } from '@clerk/backend/webhooks';

import { cleanupDeletedClerkUser } from './deletedAccountCleanup';
import { scheduleOperationalErrorReport } from '@/infrastructure/observability/operationalAlerts';

const ROUTE = '/api/clerk/webhook';

const json = (body: Record<string, unknown>, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Clerk `user.deleted` webhook. Signature is verified before anything else. */
export const processClerkWebhook = async (request: Request): Promise<Response> => {
  const signingSecret = process.env.CLERK_WEBHOOK_SIGNING_SECRET;
  if (!signingSecret) {
    scheduleOperationalErrorReport({ source: 'webhook', code: 'clerk_webhook_unconfigured', status: 503, route: ROUTE, message: 'CLERK_WEBHOOK_SIGNING_SECRET is not set, so account deletions are not cleaned up.' });
    return json({ error: 'Clerk webhook is not configured.' }, 503);
  }

  let event: Awaited<ReturnType<typeof verifyWebhook>>;
  try {
    event = await verifyWebhook(request, { signingSecret });
  } catch {
    scheduleOperationalErrorReport({ source: 'webhook', code: 'clerk_webhook_signature_invalid', status: 400, route: ROUTE, message: 'Clerk webhook signature verification failed. Check CLERK_WEBHOOK_SIGNING_SECRET against the Clerk endpoint.' });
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
    scheduleOperationalErrorReport({ source: 'webhook', code: 'clerk_user_deleted_cleanup_failed', status: 500, route: ROUTE, message: error instanceof Error ? error.message : 'Cleanup failed.' });
    return json({ error: 'Cleanup failed; Clerk will retry.' }, 500);
  }
};
