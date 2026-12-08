import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
type InsertMode = 'commit' | 'commit_ack_lost' | 'commit_throw' | 'reject' | 'throw_no_commit';

const state = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  insertMode: 'commit' as InsertMode,
  readFails: false,
  updateFails: false,
  rateLimitCalls: 0,
  emails: [] as { key: string; body: Row }[],
  delivered: new Set<string>(),
  resend: 'ok' as 'ok' | 'reject' | 'accept_then_throw' | 'throw',
}));

vi.mock('@/infrastructure/database/supabaseServer', () => ({
  getSupabaseServerConfigStatus: () => ({ configured: true }),
  getSupabaseServerClient: () => ({
    from: () => {
      const filters: Record<string, string> = {};
      let pendingInsert: Row | null = null;
      let pendingUpdate: Row | null = null;
      const q = {
        select: () => q,
        eq: (key: string, value: string) => { filters[key] = value; return q; },
        insert: (row: Row) => { pendingInsert = row; return q; },
        update: (patch: Row) => { pendingUpdate = patch; return q; },
        single: async () => {
          const row = pendingInsert as Row;
          const id = row.id as string;
          if (state.rows.has(id)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
          if (state.insertMode === 'reject') return { data: null, error: { code: '23514', message: 'check violation' } };
          if (state.insertMode === 'throw_no_commit') throw new TypeError('fetch failed');
          state.rows.set(id, { ...row, status: 'received', resend_email_id: null });
          if (state.insertMode === 'commit_ack_lost') return { data: null, error: { message: 'TypeError: fetch failed', code: '' } };
          if (state.insertMode === 'commit_throw') throw new TypeError('fetch failed');
          return { data: { id }, error: null };
        },
        maybeSingle: async () => {
          if (state.readFails) return { data: null, error: { message: 'read outage' } };
          return { data: state.rows.get(filters.id) ?? null, error: null };
        },
        then: (resolve: (value: unknown) => unknown) => {
          if (pendingUpdate) {
            if (state.updateFails) return Promise.resolve(resolve({ error: { message: 'update outage' } }));
            const row = state.rows.get(filters.id);
            if (row) Object.assign(row, pendingUpdate);
          }
          return Promise.resolve(resolve({ error: null }));
        },
      };
      return q;
    },
  }),
}));
vi.mock('@/features/business-identity/server', () => ({ getBusinessIdentity: async () => ({ supportEmail: 'support@example.test' }) }));
vi.mock('@/infrastructure/security/abuseProtection', () => ({
  consumeRateLimit: async () => { state.rateLimitCalls++; return { allowed: true, retryAfterSeconds: 0 }; },
  getRequestClientAddress: () => '203.0.113.1',
  RateLimitUnavailableError: class extends Error {},
}));

import { POST } from '@/app/api/contact/request/route';

const SUBMISSION = '6f1c2a54-8a1e-4c55-9f2e-2d3b4c5d6e7f';
const form = (overrides: Row = {}) => ({
  kind: 'support', name: 'Ada', email: 'ada@example.test', subject: 'Help', message: 'My export fails.',
  pageUrl: 'https://cardforge.example/support', submissionId: SUBMISSION, ...overrides,
});
const submit = async (body: Row) => {
  const response = await POST(new Request('https://cardforge.example/api/contact/request', { method: 'POST', body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() as Row & { receipt?: Row; error?: Row } };
};

beforeEach(() => {
  Object.assign(state, { rows: new Map(), insertMode: 'commit', readFails: false, updateFails: false, rateLimitCalls: 0, emails: [], delivered: new Set(), resend: 'ok' });
  process.env.RESEND_API_KEY = 'test-key';
  process.env.CARDFORGE_EMAIL_FROM = 'CardForge <noreply@example.test>';
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const key = (init.headers as Record<string, string>)['Idempotency-Key'];
    state.emails.push({ key, body: JSON.parse(init.body as string) as Row });
    if (state.resend === 'throw') throw new TypeError('fetch failed');
    if (state.resend === 'reject') return new Response(JSON.stringify({ message: 'Domain not verified' }), { status: 403 });
    state.delivered.add(key);
    if (state.resend === 'accept_then_throw') { state.resend = 'ok'; throw new TypeError('socket hang up'); }
    return new Response(JSON.stringify({ id: `email-${state.emails.length}` }), { status: 200 });
  });
});

describe('public contact submission outcomes', () => {
  it('stores and notifies once on a healthy submission', async () => {
    const result = await submit(form());
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, requestId: SUBMISSION, receipt: { outcome: 'committed', warnings: [] } });
    expect(state.rows.get(SUBMISSION)).toMatchObject({ status: 'emailed', resend_email_id: 'email-1' });
    expect(state.emails.map((email) => email.key)).toEqual([`contact-request-${SUBMISSION}`]);
  });

  it('reports a stored request as received when the provider rejects the notification', async () => {
    state.resend = 'reject';
    const result = await submit(form());
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ ok: true, requestId: SUBMISSION, receipt: { outcome: 'committed', warnings: ['notification_not_sent'] } });
    expect(state.rows.get(SUBMISSION)).toMatchObject({ status: 'email_failed' });
  });

  it('keeps one row and one delivery when Resend accepts but its response is lost, then the form retries', async () => {
    state.resend = 'accept_then_throw';
    const first = await submit(form());
    expect(first.status).toBe(200);
    expect(first.body.receipt).toMatchObject({ outcome: 'committed', warnings: ['notification_unconfirmed'] });
    expect(state.rows.get(SUBMISSION)).toMatchObject({ status: 'received' });

    const retry = await submit(form());
    expect(retry.status).toBe(200);
    expect(state.rows.size).toBe(1);
    expect(new Set(state.emails.map((email) => email.key))).toEqual(new Set([`contact-request-${SUBMISSION}`]));
    expect(state.delivered.size).toBe(1);
    expect(state.rateLimitCalls).toBe(2);
  });

  it('reconciles a committed insert whose acknowledgement was lost by exact-id readback', async () => {
    for (const mode of ['commit_ack_lost', 'commit_throw'] as const) {
      state.rows.clear(); state.emails = [];
      state.insertMode = mode;
      const result = await submit(form());
      expect(result.status).toBe(200);
      expect(result.body).toMatchObject({ requestId: SUBMISSION, receipt: { outcome: 'committed', warnings: [] } });
      expect(state.rows.get(SUBMISSION)).toMatchObject({ status: 'emailed' });
    }
  });

  it('returns a keyed uncertain receipt when neither the insert nor the notification can be confirmed', async () => {
    state.insertMode = 'commit_ack_lost';
    state.readFails = true;
    state.resend = 'throw';
    const result = await submit(form());
    expect(result.status).toBe(503);
    expect(result.body).toMatchObject({
      submissionId: SUBMISSION,
      error: { code: 'contact_request_unavailable', retryable: true },
      receipt: { outcome: 'uncertain', committed: null, retryable: true, nextAction: 'retry' },
    });

    state.readFails = false; state.resend = 'ok';
    const retry = await submit(form());
    expect(retry.status).toBe(200);
    expect(state.rows.size).toBe(1);
    expect(state.rows.get(SUBMISSION)).toMatchObject({ status: 'emailed' });
  });

  it('still reports success when only the notification-status update fails', async () => {
    state.updateFails = true;
    const result = await submit(form());
    expect(result.status).toBe(200);
    expect(result.body.receipt).toMatchObject({ outcome: 'committed' });
  });

  it('fails definitely, and safely retryable, when nothing accepted the request', async () => {
    state.insertMode = 'reject';
    state.resend = 'reject';
    const result = await submit(form());
    expect(result.status).toBe(503);
    expect(result.body.receipt).toBeUndefined();
    expect(result.body.error).toMatchObject({ code: 'contact_request_failed', retryable: true });
    expect(state.rows.size).toBe(0);
  });

  it('delivers by email when storage definitely rejects but warns that the inbox record is missing', async () => {
    state.insertMode = 'reject';
    const result = await submit(form());
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ requestId: null, receipt: { outcome: 'committed', warnings: ['inbox_record_unavailable'] } });
  });

  it('does not resend or spend the allowance for a replay of an already emailed submission', async () => {
    await submit(form());
    const replay = await submit(form());
    expect(replay.status).toBe(200);
    expect(replay.body).toMatchObject({ requestId: SUBMISSION, receipt: { outcome: 'committed' } });
    expect(state.emails).toHaveLength(1);
    expect(state.rateLimitCalls).toBe(2);
  });

  it('rejects reuse of a submission identity with different content', async () => {
    await submit(form());
    const changed = await submit(form({ message: 'Something else entirely.' }));
    expect(changed.status).toBe(409);
    expect(changed.body.error).toMatchObject({ kind: 'conflict', retryable: false });
    expect(state.rows.size).toBe(1);
    expect(state.emails).toHaveLength(1);
  });

  it('treats identical text without an identity as a new request', async () => {
    const { submissionId: _omit, ...unkeyed } = form();
    await submit(unkeyed);
    await submit(unkeyed);
    expect(state.rows.size).toBe(2);
    expect(new Set(state.emails.map((email) => email.key)).size).toBe(2);
  });

  it('keeps the honeypot silent', async () => {
    const result = await submit(form({ companyWebsite: 'spam.example' }));
    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(state.rows.size).toBe(0);
    expect(state.emails).toHaveLength(0);
  });
});
