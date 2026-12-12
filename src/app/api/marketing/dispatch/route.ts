import { timingSafeEqual } from 'node:crypto';

import { dispatchDueMarketingDeliveries } from '@/features/marketing-distribution/server';
import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import { scheduleOperationalErrorReport } from '@/infrastructure/observability/operationalAlerts';

const ROUTE = '/api/marketing/dispatch';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const authorized = (request: Request): boolean => {
  const configured = process.env.CARDFORGE_MARKETING_DISPATCH_SECRET ?? '';
  const received = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '') ?? '';
  const left = Buffer.from(configured);
  const right = Buffer.from(received);
  return Boolean(configured) && left.length === right.length && timingSafeEqual(left, right);
};

export async function POST(request: Request) {
  if (!authorized(request)) {
    // A scheduler that presents a token but is refused usually means the shared secret was rotated on one side.
    if (request.headers.get('authorization')) {
      scheduleOperationalErrorReport({ source: 'cron', code: 'marketing_dispatch_unauthorized', status: 403, route: ROUTE, message: 'The marketing dispatcher was called with a token that does not match CARDFORGE_MARKETING_DISPATCH_SECRET.' });
    }
    return createApiErrorResponse(403, 'owner_access_required', 'Marketing dispatcher authorization failed.');
  }
  try {
    const result = await dispatchDueMarketingDeliveries();
    const unresolved = result.results.filter((delivery) => delivery.status === 'unknown').length;
    if (unresolved > 0) {
      scheduleOperationalErrorReport({ source: 'cron', code: 'marketing_delivery_unresolved', route: ROUTE, message: `${unresolved} scheduled social deliveries stopped retrying and need an Owner check.` });
    }
    return createNoStoreJsonResponse(result);
  } catch (error) {
    console.error('Marketing dispatch failed:', error);
    return createApiErrorResponse(500, 'social_publishing_unavailable', error instanceof Error ? error.message : 'Marketing dispatch failed.');
  }
}
