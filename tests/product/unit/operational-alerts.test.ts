import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildOperationalAlertEmail,
  createOperationalErrorSignature,
  OPERATIONAL_ALERT_FALLBACK_HOURLY_CAP,
  redactOperationalText,
  reportOperationalError,
  resetOperationalAlertFallbackState,
  scheduleOperationalErrorReport,
} from '@/infrastructure/observability/operationalAlerts';

const okFetch = () => vi.fn(async () => new Response(JSON.stringify({ id: 'email_1' }), { status: 200 }));
const rpcClient = (data: unknown, error: unknown = null) => ({ rpc: vi.fn(async () => ({ data, error })) });
const report = { source: 'api' as const, code: 'pipeline_unavailable', status: 503, message: 'Pipeline store timed out', correlationId: 'corr-1' };

describe('operational error alerts', () => {
  beforeEach(() => {
    resetOperationalAlertFallbackState();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('CARDFORGE_ERROR_ALERT_EMAIL', 'owner@example.test');
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    vi.stubEnv('CARDFORGE_EMAIL_FROM', 'CardForge <alerts@example.test>');
    vi.stubEnv('VERCEL_ENV', 'preview');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does nothing until the Owner sets a recipient', async () => {
    vi.stubEnv('CARDFORGE_ERROR_ALERT_EMAIL', '');
    const client = rpcClient({ alert: true });
    const fetcher = okFetch();
    await expect(reportOperationalError(report, { client, fetcher })).resolves.toEqual({ state: 'disabled' });
    expect(client.rpc).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('redacts emails, tokens, query strings and long opaque values', () => {
    const text = redactOperationalText(
      'Failed for ada@example.test with Bearer abc.def sk_live_1234567890abcdef at https://x.test/a?token=zzz '
      + 'key eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig and 0123456789abcdef0123456789abcdef01 in src/app/api/project-sources/google-drive/callback',
    );
    expect(text).not.toContain('ada@example.test');
    expect(text).not.toContain('abc.def');
    expect(text).not.toContain('sk_live');
    expect(text).not.toContain('token=zzz');
    expect(text).not.toContain('eyJhbGci');
    expect(text).not.toContain('0123456789abcdef0123456789abcdef01');
    expect(text).toContain('https://x.test/a');
    expect(text).toContain('src/app/api/project-sources/google-drive/callback');
    expect(redactOperationalText('x'.repeat(500)).length).toBeLessThanOrEqual(300);
  });

  it('gives the same failure one signature even when ids and counts differ', async () => {
    const first = await createOperationalErrorSignature({ ...report, message: 'Row 3e4a1c2b-0000-4000-8000-000000000001 failed after 12 tries' });
    const second = await createOperationalErrorSignature({ ...report, message: 'Row 9f9f9f9f-1111-4111-8111-111111111111 failed after 7 tries' });
    const other = await createOperationalErrorSignature({ ...report, code: 'roadmap_database_unavailable' });
    expect(first).toMatch(/^[0-9a-f]{64}$/u);
    expect(second).toBe(first);
    expect(other).not.toBe(first);
  });

  it('records the event and emails the Owner when the store says an alert is due', async () => {
    const client = rpcClient({
      alert: true,
      occurrences_since_last_alert: 3,
      pending: [{ source: 'webhook', code: 'stripe_webhook_signature_invalid', route: '/api/billing/webhook', status: 400, message: 'x', pending_count: 5 }],
    });
    const fetcher = okFetch();

    await expect(reportOperationalError(report, { client, fetcher, now: () => 1_700_000_000_000 })).resolves.toEqual({ state: 'sent' });

    expect(client.rpc).toHaveBeenCalledWith('cardforge_record_operational_event', expect.objectContaining({
      p_source: 'api',
      p_code: 'pipeline_unavailable',
      p_status: 503,
      p_dedupe_seconds: 900,
    }));
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as { to: string; subject: string; text: string };
    expect(body.to).toBe('owner@example.test');
    expect(body.subject).toBe('[CardForge preview] api failure: pipeline_unavailable 503');
    expect(body.text).toContain('Correlation id: corr-1');
    expect(body.text).toContain('Occurrences since the last alert for this failure: 3');
    expect(body.text).toContain('5× webhook stripe_webhook_signature_invalid 400 at /api/billing/webhook');
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toMatch(/^operational-alert-[0-9a-f]{32}-\d+$/u);
  });

  it('stays quiet when the store de-duplicates the failure', async () => {
    const fetcher = okFetch();
    await expect(reportOperationalError(report, { client: rpcClient({ alert: false, occurrences_since_last_alert: 2, pending: [] }), fetcher }))
      .resolves.toEqual({ state: 'suppressed' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('falls back to per-instance de-duplication and a tighter cap when the store is unavailable', async () => {
    const fetcher = okFetch();
    const client = rpcClient(null, { message: 'down' });
    let now = 1_700_000_000_000;
    const states: string[] = [];
    states.push((await reportOperationalError(report, { client, fetcher, now: () => now })).state);
    states.push((await reportOperationalError(report, { client, fetcher, now: () => now })).state);
    expect(states).toEqual(['sent', 'suppressed']);
    expect(String(JSON.parse(String((fetcher.mock.calls[0] as unknown as [string, RequestInit])[1].body)).text))
      .toContain('de-duplicated only on one server instance');

    for (let index = 0; index < OPERATIONAL_ALERT_FALLBACK_HOURLY_CAP + 2; index += 1) {
      now += 1_000;
      await reportOperationalError({ ...report, code: `distinct_${String.fromCharCode(97 + index)}` }, { client: null, fetcher, now: () => now });
    }
    expect(fetcher).toHaveBeenCalledTimes(OPERATIONAL_ALERT_FALLBACK_HOURLY_CAP);
  });

  it('never throws when email delivery fails', async () => {
    const fetcher = vi.fn(async () => { throw new Error('network'); });
    await expect(reportOperationalError(report, { client: rpcClient({ alert: true, pending: [] }), fetcher }))
      .resolves.toEqual({ state: 'failed' });
  });

  it('keeps request data out of the email body', () => {
    const built = buildOperationalAlertEmail(
      { ...report, message: 'Upload <b>from</b> ada@example.test failed with whsec_abcdefghijk' },
      { alert: true, occurrencesSinceLastAlert: 1, pending: [] },
      { at: new Date('2026-12-12T00:00:00Z'), usedFallback: false },
    );
    expect(built.text).not.toContain('ada@example.test');
    expect(built.text).not.toContain('whsec_abcdefghijk');
    expect(built.html).toContain('&lt;b&gt;from&lt;/b&gt;');
    expect(built.html).not.toContain('<b>');
  });

  it('schedules nothing when alerts are off', () => {
    vi.stubEnv('CARDFORGE_ERROR_ALERT_EMAIL', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    scheduleOperationalErrorReport(report);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
