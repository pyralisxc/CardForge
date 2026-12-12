/** Resend transport. Callers own message intent, recipients and idempotency keys. */
export interface SendResendEmailInput {
  apiKey: string;
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  text: string;
  html: string;
  idempotencyKey: string;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
}

export type SendResendEmailResult =
  | { ok: true; id: string | null }
  | { ok: false; message: string; status?: number };

export const sendResendEmail = async ({
  apiKey,
  from,
  to,
  replyTo,
  subject,
  text,
  html,
  idempotencyKey,
  fetcher = fetch,
  signal,
}: SendResendEmailInput): Promise<SendResendEmailResult> => {
  if (!apiKey || !from || !to) {
    return { ok: false, message: 'Transactional email is not configured.' };
  }

  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({
      from,
      to,
      ...(replyTo ? { reply_to: replyTo } : {}),
      subject,
      text,
      html,
    }),
    ...(signal ? { signal } : {}),
  });

  const body = await response.json().catch(() => ({})) as { id?: string; message?: string; error?: string };
  if (!response.ok) {
    return { ok: false, message: body.message ?? body.error ?? 'Unable to send email.', status: response.status };
  }

  return { ok: true, id: body.id ?? null };
};
