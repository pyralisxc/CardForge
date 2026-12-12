import { after } from 'next/server';

import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { sendResendEmail } from '@/infrastructure/email/resendEmail';
import { resolveWithTimeoutOrThrow } from '@/shared/asyncTimeout';

/**
 * Server error alerts for the Owner.
 *
 * Every server failure is already written to Vercel runtime logs. This adds one
 * small, opt-in path that also records the failure in Supabase and emails the
 * Owner through the existing Resend sender. Nothing runs until
 * CARDFORGE_ERROR_ALERT_EMAIL is set.
 *
 * Alerts never carry request bodies, headers, user input or stack traces: only a
 * stable code, the route file, a redacted short message and a correlation id to
 * search the runtime logs with.
 */

export type OperationalErrorSource = 'api' | 'render' | 'webhook' | 'mcp' | 'cron';

export interface OperationalErrorReport {
  source: OperationalErrorSource;
  /** Stable machine code, e.g. an ApiErrorCode or a webhook failure name. */
  code: string;
  /** HTTP status when there is one. */
  status?: number | null;
  /** Route file or tool name, never a concrete URL with user identifiers. */
  route?: string | null;
  message?: string | null;
  correlationId?: string | null;
}

export interface OperationalAlertDecision {
  alert: boolean;
  occurrencesSinceLastAlert: number;
  pending: Array<{
    source: string;
    code: string;
    route: string;
    status: number | null;
    message: string;
    pendingCount: number;
  }>;
}

interface OperationalAlertRpcClient {
  rpc: (
    name: string,
    parameters: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

export interface OperationalAlertDependencies {
  client?: OperationalAlertRpcClient | null;
  fetcher?: typeof fetch;
  now?: () => number;
}

export const OPERATIONAL_ALERT_DEDUPE_SECONDS = 15 * 60;
export const OPERATIONAL_ALERT_HOURLY_CAP = 12;
/** Without the database the dedupe is per server instance, so the cap is tighter. */
export const OPERATIONAL_ALERT_FALLBACK_HOURLY_CAP = 4;
const PROVIDER_TIMEOUT_MS = 4_000;
const MESSAGE_LIMIT = 300;

const EMAIL_PATTERN = /[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+/gu;
const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[^\s"']+/giu,
  /\b(?:sk|rk|pk|whsec|re|ghp|gho|ghs|github_pat|sbp|sb_secret|sb_publishable)_[A-Za-z0-9_-]{6,}/gu,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+)?/gu,
  // Long opaque runs (keys, hex digests, base64). Slashes are excluded so file paths survive.
  /\b(?=[A-Za-z0-9+_-]*\d)(?=[A-Za-z0-9+_-]*[A-Za-z])[A-Za-z0-9+_-]{32,}={0,2}/gu,
];

/** Remove anything that can identify a person or unlock an account. */
export const redactOperationalText = (value: string | null | undefined, maxLength = MESSAGE_LIMIT): string => {
  if (typeof value !== 'string') return '';
  let text = value.replace(/\s+/gu, ' ').trim();
  text = text.replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/giu, '$1');
  text = text.replace(EMAIL_PATTERN, '[email]');
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, '[redacted]');
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
};

/** Identifiers vary per request; the signature must not. */
const normalizeForSignature = (value: string): string => value
  .toLowerCase()
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu, ':id')
  .replace(/\b[a-z]+_(?=[a-z0-9]*\d)[a-z0-9]{8,}\b/gu, ':id')
  .replace(/\d+/gu, '#')
  .slice(0, 160);

const sha256Hex = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const createOperationalErrorSignature = (report: OperationalErrorReport): Promise<string> => sha256Hex([
  report.source,
  report.code,
  report.status ?? '',
  report.route ?? '',
  normalizeForSignature(redactOperationalText(report.message, 160)),
].join('|'));

export const getOperationalAlertRecipient = (): string => process.env.CARDFORGE_ERROR_ALERT_EMAIL?.trim() ?? '';

/** Alerts are off until the Owner names a recipient. */
export const isOperationalAlertingEnabled = (): boolean => getOperationalAlertRecipient().length > 0;

const fallbackState = {
  lastAlertAt: new Map<string, number>(),
  suppressed: new Map<string, number>(),
  hourStartedAt: 0,
  sentThisHour: 0,
};

/** Test hook: per-instance fallback state is otherwise process-lifetime. */
export const resetOperationalAlertFallbackState = () => {
  fallbackState.lastAlertAt.clear();
  fallbackState.suppressed.clear();
  fallbackState.hourStartedAt = 0;
  fallbackState.sentThisHour = 0;
};

const decideWithoutDatabase = (signature: string, now: number): OperationalAlertDecision => {
  const suppressed = (fallbackState.suppressed.get(signature) ?? 0) + 1;
  if (now - fallbackState.hourStartedAt >= 3_600_000) {
    fallbackState.hourStartedAt = now;
    fallbackState.sentThisHour = 0;
  }
  const last = fallbackState.lastAlertAt.get(signature);
  const due = last === undefined || now - last >= OPERATIONAL_ALERT_DEDUPE_SECONDS * 1_000;
  if (!due || fallbackState.sentThisHour >= OPERATIONAL_ALERT_FALLBACK_HOURLY_CAP) {
    fallbackState.suppressed.set(signature, suppressed);
    return { alert: false, occurrencesSinceLastAlert: suppressed, pending: [] };
  }
  fallbackState.lastAlertAt.set(signature, now);
  fallbackState.suppressed.set(signature, 0);
  fallbackState.sentThisHour += 1;
  return { alert: true, occurrencesSinceLastAlert: suppressed, pending: [] };
};

const readDecision = (data: unknown): OperationalAlertDecision | null => {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (typeof record.alert !== 'boolean') return null;
  const pending = Array.isArray(record.pending) ? record.pending : [];
  return {
    alert: record.alert,
    occurrencesSinceLastAlert: typeof record.occurrences_since_last_alert === 'number'
      ? record.occurrences_since_last_alert
      : 1,
    pending: pending.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const item = entry as Record<string, unknown>;
      return [{
        source: String(item.source ?? ''),
        code: String(item.code ?? ''),
        route: String(item.route ?? ''),
        status: typeof item.status === 'number' ? item.status : null,
        message: redactOperationalText(String(item.message ?? ''), 160),
        pendingCount: typeof item.pending_count === 'number' ? item.pending_count : 0,
      }];
    }),
  };
};

const describeEnvironment = () => ({
  environment: process.env.VERCEL_ENV?.trim() || process.env.NODE_ENV || 'unknown',
  revision: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? '',
});

const escapeHtml = (value: string): string => value
  .replace(/&/gu, '&amp;')
  .replace(/</gu, '&lt;')
  .replace(/>/gu, '&gt;')
  .replace(/"/gu, '&quot;')
  .replace(/'/gu, '&#39;');

export const buildOperationalAlertEmail = (
  report: OperationalErrorReport,
  decision: OperationalAlertDecision,
  options: { at: Date; usedFallback: boolean },
) => {
  const { environment, revision } = describeEnvironment();
  const status = report.status ? ` ${report.status}` : '';
  const subject = `[CardForge ${environment}] ${report.source} failure: ${report.code}${status}`;
  const lines = [
    `CardForge recorded a server failure in ${environment}${revision ? ` (revision ${revision})` : ''}.`,
    '',
    `Source: ${report.source}`,
    `Code: ${report.code}${status}`,
    ...(report.route ? [`Route: ${report.route}`] : []),
    ...(report.message ? [`Message: ${redactOperationalText(report.message)}`] : []),
    ...(report.correlationId ? [`Correlation id: ${report.correlationId}`] : []),
    `Time: ${options.at.toISOString()}`,
    `Occurrences since the last alert for this failure: ${decision.occurrencesSinceLastAlert}`,
  ];
  if (decision.pending.length > 0) {
    lines.push('', 'Other failures held back since their last alert:');
    for (const item of decision.pending) {
      lines.push(`- ${item.pendingCount}× ${item.source} ${item.code}${item.status ? ` ${item.status}` : ''}${item.route ? ` at ${item.route}` : ''}${item.message ? `: ${item.message}` : ''}`);
    }
  }
  lines.push(
    '',
    options.usedFallback
      ? 'The operational event store was unavailable, so this alert was de-duplicated only on one server instance.'
      : `The same failure alerts at most once every ${OPERATIONAL_ALERT_DEDUPE_SECONDS / 60} minutes; repeats are counted and summarized in the next alert.`,
    'Search Vercel runtime logs for the correlation id for full details. This email never includes request data.',
  );
  const text = lines.join('\n');
  const html = `<main style="font-family:Arial,sans-serif;color:#1f2933;line-height:1.5"><pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(text)}</pre></main>`;
  return { subject, text, html };
};

/**
 * Record one failure and, when due, email the Owner. Never throws: an alerting
 * failure only writes to the runtime log, so it cannot change the response.
 */
export const reportOperationalError = async (
  report: OperationalErrorReport,
  dependencies: OperationalAlertDependencies = {},
): Promise<{ state: 'disabled' | 'suppressed' | 'sent' | 'failed' }> => {
  const recipient = getOperationalAlertRecipient();
  if (!recipient) return { state: 'disabled' };
  try {
    const now = dependencies.now?.() ?? Date.now();
    const signature = await createOperationalErrorSignature(report);
    const message = redactOperationalText(report.message);
    const client = dependencies.client === undefined ? getSupabaseServerClient() : dependencies.client;

    let decision: OperationalAlertDecision | null = null;
    if (client) {
      try {
        const { data, error } = await resolveWithTimeoutOrThrow(Promise.resolve(client.rpc('cardforge_record_operational_event', {
          p_signature: signature,
          p_source: report.source,
          p_code: report.code.slice(0, 120),
          p_route: (report.route ?? '').slice(0, 200),
          p_status: report.status ?? null,
          p_message: message,
          p_dedupe_seconds: OPERATIONAL_ALERT_DEDUPE_SECONDS,
          p_hourly_cap: OPERATIONAL_ALERT_HOURLY_CAP,
        })), PROVIDER_TIMEOUT_MS);
        if (error) console.error('Operational event store rejected an event:', error);
        else decision = readDecision(data);
      } catch (error) {
        console.error('Operational event store was unavailable:', error);
      }
    }
    const usedFallback = decision === null;
    decision ??= decideWithoutDatabase(signature, now);
    if (!decision.alert) return { state: 'suppressed' };

    const built = buildOperationalAlertEmail(report, decision, { at: new Date(now), usedFallback });
    const result = await sendResendEmail({
      apiKey: process.env.RESEND_API_KEY?.trim() ?? '',
      from: process.env.CARDFORGE_EMAIL_FROM?.trim() ?? '',
      to: recipient,
      subject: built.subject,
      text: built.text,
      html: built.html,
      // One key per signature per dedupe window, so a retried send cannot double-deliver.
      idempotencyKey: `operational-alert-${signature.slice(0, 32)}-${Math.floor(now / (OPERATIONAL_ALERT_DEDUPE_SECONDS * 1_000))}`,
      fetcher: dependencies.fetcher,
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    if (!result.ok) {
      console.error(`Operational alert email was not sent: ${result.message}`);
      return { state: 'failed' };
    }
    return { state: 'sent' };
  } catch (error) {
    console.error('Operational alert failed:', error);
    return { state: 'failed' };
  }
};

/**
 * Report without delaying the response. Inside a request Next's `after` keeps the
 * work alive past the response; elsewhere (scripts, tests) it runs detached.
 */
export const scheduleOperationalErrorReport = (report: OperationalErrorReport): void => {
  if (!isOperationalAlertingEnabled()) return;
  const run = () => reportOperationalError(report).then(() => undefined);
  try {
    after(run);
  } catch {
    void run();
  }
};
