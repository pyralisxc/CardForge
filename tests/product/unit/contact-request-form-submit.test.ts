import { describe, expect, it, vi } from 'vitest';

import {
  CONTACT_REQUEST_UNCONFIRMED_MESSAGE,
  submitContactRequest,
} from '@/features/contact/lib/contactRequestSubmission';

const payload = { kind: 'support', subject: 'Help', submissionId: 'sub-1' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});
const receipt = (outcome: 'committed' | 'uncertain', warnings: string[] = []) => ({
  outcome, committed: outcome === 'committed' ? true : null, warnings, retryable: outcome === 'uncertain', nextAction: 'none',
});

describe('contact request form submission', () => {
  it('treats a dropped connection as unconfirmed and safe to resend, not as a raw browser error', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(submitContactRequest(payload, fetchImpl)).resolves.toEqual({
      status: 'unconfirmed', message: CONTACT_REQUEST_UNCONFIRMED_MESSAGE,
    });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).submissionId).toBe('sub-1');
  });

  it('keeps the unconfirmed message for a server uncertain receipt', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(503, { receipt: receipt('uncertain'), error: { code: 'unavailable', message: 'Unavailable' } }));
    await expect(submitContactRequest(payload, fetchImpl)).resolves.toMatchObject({ status: 'unconfirmed' });
  });

  it('reports a definite server rejection with its message', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(400, { error: { code: 'invalid_input', kind: 'invalid_input', message: 'Email is invalid.' } }));
    const outcome = await submitContactRequest(payload, fetchImpl);
    expect(outcome.status).toBe('error');
    expect(outcome.message).toContain('Email is invalid.');
  });

  it('says received when the request is stored but the notification was not sent', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(200, { ok: true, receipt: receipt('committed', ['notification_not_sent']) }));
    await expect(submitContactRequest(payload, fetchImpl)).resolves.toEqual({
      status: 'sent', message: 'Request received. CardForge will follow up through the email you provided.',
    });
  });
});
