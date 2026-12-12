import type { Instrumentation } from 'next';

/**
 * Next calls this for server errors that no route caught: render crashes in
 * Server Components, uncaught Route Handler and Server Action exceptions, and
 * Proxy failures. Handled API failures report through createApiErrorResponse.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { isOperationalAlertingEnabled, reportOperationalError } = await import('@/infrastructure/observability/operationalAlerts');
  if (!isOperationalAlertingEnabled()) return;

  const name = error instanceof Error ? error.name : 'Error';
  const message = error instanceof Error ? error.message : String(error);
  const digest = typeof error === 'object' && error !== null && 'digest' in error ? String(error.digest) : null;
  await reportOperationalError({
    source: context.routeType === 'render' ? 'render' : 'api',
    code: `uncaught_${context.routeType}_${name}`.slice(0, 120),
    route: context.routePath,
    message,
    // React's digest is what the runtime log and the error page show for a render crash.
    correlationId: digest,
  });
};
