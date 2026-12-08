import { randomUUID } from 'node:crypto';

import {
  buildContactRequestEmail,
  markContactRequestEmailResult,
  normalizeContactRequestInput,
  readContactSubmission,
  recordContactSubmission,
  sendResendEmail,
} from '@/features/contact/server';
import type { ContactSubmission } from '@/features/contact/server';
import { getBusinessIdentity } from '@/features/business-identity/server';
import {
  createApiErrorResponse,
  createMutationReceiptResponse,
  createNoStoreJsonResponse,
  createRateLimitErrorResponse,
} from '@/infrastructure/http/apiResponses';
import { committedReceipt, uncertainReceipt } from '@/shared/mutationReceipt';
import {
  consumeRateLimit,
  getRequestClientAddress,
  RateLimitUnavailableError,
} from '@/infrastructure/security/abuseProtection';

export const dynamic = 'force-dynamic';

const SUBMISSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type NotificationResult = { state: 'sent'; id: string | null } | { state: 'rejected'; message: string } | { state: 'unknown' };

const sendNotification = async (
  request: ContactSubmission,
  supportEmail: string,
  submissionId: string,
): Promise<NotificationResult> => {
  const built = buildContactRequestEmail(request);
  try {
    const result = await sendResendEmail({
      apiKey: process.env.RESEND_API_KEY ?? '',
      from: process.env.CARDFORGE_EMAIL_FROM ?? '',
      to: supportEmail,
      replyTo: request.email,
      subject: built.subject,
      text: built.text,
      html: built.html,
      // Resend deduplicates this key for 24 hours, so a retry of the same
      // submission cannot deliver a second notification.
      idempotencyKey: `contact-request-${submissionId}`,
    });
    if (result.ok) return { state: 'sent', id: result.id };
    // 409: the same key is still in flight or was used with another payload; the first attempt may deliver.
    if (result.status === 409 || (result.status !== undefined && result.status >= 500)) return { state: 'unknown' };
    return { state: 'rejected', message: result.message };
  } catch (error) {
    console.error('Contact notification acknowledgement was unavailable:', error);
    return { state: 'unknown' };
  }
};

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    if (typeof body.companyWebsite === 'string' && body.companyWebsite.trim()) {
      return createNoStoreJsonResponse({ ok: true });
    }
    const normalized = normalizeContactRequestInput(body);
    if (!normalized.ok) {
      return createApiErrorResponse(400, 'contact_request_invalid', normalized.message);
    }
    const contact = normalized.value;
    const keyed = typeof body.submissionId === 'string' && SUBMISSION_ID.test(body.submissionId);
    const submissionId = keyed ? (body.submissionId as string).toLowerCase() : randomUUID();

    // A replay of an already stored submission does not spend the abuse allowance again.
    const prior = keyed ? await readContactSubmission(submissionId, contact) : null;
    if (prior?.state === 'conflict') return conflictResponse();

    if (prior?.state !== 'stored') {
      const clientAddress = getRequestClientAddress(request);
      const decisions = await Promise.all([
        consumeRateLimit({ action: 'contact-ip', identity: clientAddress, limit: 5, windowSeconds: 3600 }),
        consumeRateLimit({ action: 'contact-email', identity: contact.email.toLowerCase(), limit: 10, windowSeconds: 86400 }),
      ]);
      if (decisions.some((decision) => !decision.allowed)) {
        return createRateLimitErrorResponse('Too many contact requests.', {
          retryAfterSeconds: Math.max(...decisions.filter((decision) => !decision.allowed).map((decision) => decision.retryAfterSeconds)),
          resource: 'contact_requests',
          maximum: 5,
          unit: 'requests_per_hour_per_address',
        });
      }
    }

    const supportEmail = (await getBusinessIdentity()).supportEmail;
    const record = prior?.state === 'stored' ? prior : await recordContactSubmission(submissionId, contact);
    if (record.state === 'conflict') return conflictResponse();
    const stored = record.state === 'stored';
    const responseBody = { submissionId, requestId: stored ? submissionId : null };

    if (stored && (record.status === 'emailed' || record.status === 'closed')) {
      return createMutationReceiptResponse(committedReceipt(), { ...responseBody, emailId: record.resendEmailId }, UNCERTAIN);
    }

    const notification = await sendNotification(contact, supportEmail, submissionId);
    if (stored && notification.state !== 'unknown') {
      await markContactRequestEmailResult({
        id: submissionId,
        ok: notification.state === 'sent',
        resendEmailId: notification.state === 'sent' ? notification.id : null,
      });
    }
    const emailId = notification.state === 'sent' ? notification.id : null;

    if (notification.state === 'sent') {
      const warnings = record.state === 'unknown' ? ['inbox_record_unconfirmed']
        : record.state === 'absent' ? ['inbox_record_unavailable'] : [];
      return createMutationReceiptResponse(committedReceipt(warnings), { ...responseBody, emailId }, UNCERTAIN);
    }
    if (stored) {
      const warning = notification.state === 'rejected' ? 'notification_not_sent' : 'notification_unconfirmed';
      return createMutationReceiptResponse(committedReceipt([warning]), { ...responseBody, emailId }, UNCERTAIN);
    }
    if (record.state === 'unknown' || notification.state === 'unknown') {
      return createMutationReceiptResponse(
        uncertainReceipt(['request_outcome_unconfirmed'], { keyedRetry: true }),
        responseBody,
        UNCERTAIN,
      );
    }
    // Neither the inbox nor the notification accepted the request.
    return createApiErrorResponse(503, 'contact_request_failed', notification.message, {
      nextAction: 'Nothing was received. Send the request again.',
    });
  } catch (error) {
    if (error instanceof SyntaxError) {
      return createApiErrorResponse(400, 'invalid_json', 'Request body must be valid JSON.');
    }
    if (error instanceof RateLimitUnavailableError) {
      return createApiErrorResponse(503, 'service_unavailable', error.message);
    }
    console.error('Failed to submit contact request:', error);
    return createApiErrorResponse(500, 'contact_request_failed', 'Unable to submit request.');
  }
}

const UNCERTAIN = {
  code: 'contact_request_unavailable' as const,
  message: 'CardForge could not confirm whether your request was received.',
  nextAction: 'Send the same request again. It will not create a duplicate.',
};

const conflictResponse = () => createApiErrorResponse(409, 'contact_request_invalid', 'This request was already submitted with different content. Start a new request.', {
  kind: 'conflict',
  retryable: false,
});
