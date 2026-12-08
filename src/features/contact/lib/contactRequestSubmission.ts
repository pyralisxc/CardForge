import { readMutationResponse } from '@/infrastructure/http/clientResponses';

export const CONTACT_REQUEST_UNCONFIRMED_MESSAGE =
  'CardForge could not confirm your request was received. Press Send again: it will not create a duplicate.';

export type ContactRequestSubmitOutcome =
  | { status: 'sent'; message: string }
  | { status: 'unconfirmed'; message: string }
  | { status: 'error'; message: string };

/**
 * Posts one keyed contact submission. A dropped connection after the request
 * left the browser is reported as unconfirmed, not as a failure: the server may
 * already hold it, and resending the same submission id cannot duplicate it.
 */
export const submitContactRequest = async (
  payload: Record<string, unknown> & { submissionId: string },
  fetchImpl: typeof fetch = fetch,
): Promise<ContactRequestSubmitOutcome> => {
  let response: Response;
  try {
    response = await fetchImpl('/api/contact/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    return { status: 'unconfirmed', message: CONTACT_REQUEST_UNCONFIRMED_MESSAGE };
  }

  const { receipt, error } = await readMutationResponse(response, 'Unable to send the request.');
  if (receipt?.outcome === 'uncertain') return { status: 'unconfirmed', message: CONTACT_REQUEST_UNCONFIRMED_MESSAGE };
  if (error) return { status: 'error', message: error.message };

  return {
    status: 'sent',
    message: receipt?.warnings.some((warning) => warning.startsWith('notification_'))
      ? 'Request received. CardForge will follow up through the email you provided.'
      : 'Request sent. CardForge will follow up through the email you provided.',
  };
};
