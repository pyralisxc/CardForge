import { describe, expect, it } from 'vitest';

import { createMutationReceiptResponse } from '@/infrastructure/http/apiResponses';
import { readMutationResponse } from '@/infrastructure/http/clientResponses';
import { isDefiniteSupabaseWriteRejection } from '@/infrastructure/database/supabaseErrors';
import { committedReceipt, parseMutationReceipt, uncertainReceipt } from '@/shared/mutationReceipt';

const UNCERTAIN = { code: 'contact_request_unavailable' as const, message: 'Not confirmed.', nextAction: 'Read it.' };

describe('shared mutation receipt', () => {
  it('keeps a committed write a success, warnings included', async () => {
    const response = createMutationReceiptResponse(committedReceipt(['refresh_failed']), { id: 'a' }, UNCERTAIN);
    expect(response.status).toBe(200);
    const read = await readMutationResponse(response, 'fallback');
    expect(read.error).toBeNull();
    expect(read.body).toMatchObject({ ok: true, id: 'a' });
    expect(read.receipt).toEqual({ outcome: 'committed', committed: true, warnings: ['refresh_failed'], retryable: false, nextAction: 'none' });
  });

  it('returns an uncertain write as a 503 that still carries the receipt', async () => {
    const response = createMutationReceiptResponse(uncertainReceipt(['unconfirmed']), { id: 'a' }, UNCERTAIN);
    expect(response.status).toBe(503);
    const read = await readMutationResponse(response, 'fallback');
    expect(read.error).toMatchObject({ status: 503, code: 'contact_request_unavailable', kind: 'unavailable', retryable: false, nextAction: 'Read it.' });
    expect(read.receipt).toMatchObject({ outcome: 'uncertain', committed: null, nextAction: 'read' });
  });

  it('only marks keyed uncertain writes as safe to retry', () => {
    expect(uncertainReceipt([], { keyedRetry: true })).toMatchObject({ retryable: true, nextAction: 'retry' });
    expect(uncertainReceipt([])).toMatchObject({ retryable: false, nextAction: 'read' });
  });

  it('rejects malformed or contradictory receipts', () => {
    expect(parseMutationReceipt(null)).toBeNull();
    expect(parseMutationReceipt({ ...committedReceipt(), committed: null })).toBeNull();
    expect(parseMutationReceipt({ ...uncertainReceipt([]), committed: true })).toBeNull();
    expect(parseMutationReceipt({ ...committedReceipt(), nextAction: 'replay' })).toBeNull();
  });

  it('treats only pre-commit PostgreSQL classes as definite write rejections', () => {
    expect(isDefiniteSupabaseWriteRejection({ code: '23505' })).toBe(true);
    expect(isDefiniteSupabaseWriteRejection({ code: '42501' })).toBe(true);
    expect(isDefiniteSupabaseWriteRejection({ code: '', message: 'TypeError: fetch failed' })).toBe(false);
    expect(isDefiniteSupabaseWriteRejection({ code: '57014' })).toBe(false);
    expect(isDefiniteSupabaseWriteRejection(new TypeError('fetch failed'))).toBe(false);
  });
});
