import { afterEach, describe, expect, it, vi } from 'vitest';

const alerts = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock('@/infrastructure/observability/operationalAlerts', () => ({ scheduleOperationalErrorReport: alerts.schedule }));

import { createApiErrorResponse, createMutationReceiptResponse } from '@/infrastructure/http/apiResponses';
import { uncertainReceipt } from '@/shared/mutationReceipt';

describe('API error alerts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports server failures with their correlation id and never client errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    createApiErrorResponse(400, 'pipeline_request_invalid', 'Bad input.');
    createApiErrorResponse(404, 'studio_document_not_found', 'Missing.');
    expect(alerts.schedule).not.toHaveBeenCalled();

    const response = createApiErrorResponse(500, 'owner_operations_unavailable', 'Unable to load owner operations.');
    const body = await response.json() as { correlationId: string };
    expect(alerts.schedule).toHaveBeenCalledWith({
      source: 'api',
      code: 'owner_operations_unavailable',
      status: 500,
      message: 'Unable to load owner operations.',
      correlationId: body.correlationId,
    });
  });

  it('reports an uncertain write outcome as a server failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = createMutationReceiptResponse(uncertainReceipt([]), {}, { code: 'contact_request_unavailable', message: 'Not confirmed.', nextAction: 'Read it.' });
    expect(response.status).toBe(503);
    expect(alerts.schedule).toHaveBeenCalledWith(expect.objectContaining({ code: 'contact_request_unavailable', status: 503 }));
  });
});
