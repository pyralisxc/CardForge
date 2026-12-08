import { ownerContactRequest } from '../model/ownerInboxContract';
import type { ContactRequest } from '@/features/contact/model/contactRequest';
import {
  isDefiniteSupabaseWriteRejection,
  isMissingSupabaseTableError,
  isSupabaseUniqueViolation,
} from '@/infrastructure/database/supabaseErrors';
import {
  getSupabaseServerClient,
  getSupabaseServerConfigStatus,
} from '@/infrastructure/database/supabaseServer';

type ContactRequestRow = {
  id: string;
  kind: ContactRequest['kind'];
  name: string;
  email: string;
  subject: string;
  message: string;
  page_url: string | null;
  status: ContactRequest['status'];
  resend_email_id: string | null;
  created_at: string;
};

const mapContactRequestRow = (row: ContactRequestRow): ContactRequest => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  email: row.email,
  subject: row.subject,
  message: row.message,
  pageUrl: row.page_url,
  status: row.status,
  resendEmailId: row.resend_email_id,
  createdAt: row.created_at,
});

export class ContactRequestStoreError extends Error {
  constructor(message: string, public readonly status: number = 503) { super(message); this.name = 'ContactRequestStoreError'; }
}
const CONTACT_COLUMNS = 'id,kind,name,email,subject,message,page_url,status,resend_email_id,created_at';
const validateContactRow = (value: unknown): ContactRequest => {
  if (!value || typeof value !== 'object') throw new ContactRequestStoreError('Contact request data could not be verified.');
  const parsed = ownerContactRequest.safeParse(mapContactRequestRow(value as ContactRequestRow));
  if (!parsed.success) throw new ContactRequestStoreError('Contact request data could not be verified.');
  return parsed.data;
};
const requireContactStore = () => {
  const db = getSupabaseServerClient();
  if (!getSupabaseServerConfigStatus().configured || !db) throw new ContactRequestStoreError('Owner inbox storage is unavailable; no empty or absent result was established.');
  return db;
};
export const getContactRequests = async (): Promise<ContactRequest[]> => {
  const { data, error } = await requireContactStore().from('cardforge_contact_requests').select(CONTACT_COLUMNS).order('created_at', { ascending: false }).limit(50);
  if (error || !Array.isArray(data)) throw new ContactRequestStoreError('Owner inbox is unavailable; an empty window was not established.');
  return data.map(validateContactRow);
};
export const getContactRequest = async (id: string): Promise<ContactRequest | null> => {
  const { data, error } = await requireContactStore().from('cardforge_contact_requests').select(CONTACT_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw new ContactRequestStoreError('Exact contact request is unavailable; absence was not established.');
  if (data === null) return null;
  const request = validateContactRow(data);
  if (request.id !== id) throw new ContactRequestStoreError('Exact contact identity could not be verified; no other request was substituted.');
  return request;
};

type PublicContactRequest = Pick<ContactRequest, 'kind' | 'name' | 'email' | 'subject' | 'message'> & { pageUrl: string };

/** What the store can prove about one keyed public submission. */
export type ContactSubmissionRecord =
  | { state: 'stored'; status: ContactRequest['status']; resendEmailId: string | null }
  | { state: 'absent' }
  | { state: 'conflict' }
  | { state: 'unknown' }
  | { state: 'not_configured' };

const SUBMISSION_COLUMNS = 'id,kind,name,email,subject,message,page_url,status,resend_email_id';

/** Exact-id readback. Absence is reported, never used as proof that an in-flight insert cannot finish. */
export const readContactSubmission = async (id: string, request: PublicContactRequest): Promise<ContactSubmissionRecord> => {
  const supabase = getSupabaseServerClient();
  if (!getSupabaseServerConfigStatus().configured || !supabase) return { state: 'not_configured' };
  try {
    const { data, error } = await supabase.from('cardforge_contact_requests').select(SUBMISSION_COLUMNS).eq('id', id).maybeSingle();
    if (error) {
      if (isMissingSupabaseTableError(error)) return { state: 'not_configured' };
      console.error('Failed to read contact submission:', error);
      return { state: 'unknown' };
    }
    if (data === null) return { state: 'absent' };
    const row = data as Pick<ContactRequestRow, 'id' | 'kind' | 'name' | 'email' | 'subject' | 'message' | 'page_url' | 'status' | 'resend_email_id'>;
    if (row.id !== id) return { state: 'unknown' };
    const same = row.kind === request.kind && row.name === request.name && row.email === request.email
      && row.subject === request.subject && row.message === request.message
      && (row.page_url ?? '') === request.pageUrl;
    return same ? { state: 'stored', status: row.status, resendEmailId: row.resend_email_id } : { state: 'conflict' };
  } catch (error) {
    console.error('Contact submission readback was unavailable:', error);
    return { state: 'unknown' };
  }
};

/**
 * Store one public submission under its client-chosen identity. Replaying the
 * same identity and content returns the existing row instead of a second one.
 * An insert whose acknowledgement is lost is reconciled by exact-id readback;
 * if that is also unavailable the result is `unknown`, never "not stored".
 */
export const recordContactSubmission = async (
  id: string,
  request: PublicContactRequest,
): Promise<ContactSubmissionRecord> => {
  const supabase = getSupabaseServerClient();
  if (!getSupabaseServerConfigStatus().configured || !supabase) return { state: 'not_configured' };

  let insertError: unknown = null;
  try {
    const { data, error } = await supabase.from('cardforge_contact_requests').insert({
      id,
      kind: request.kind,
      name: request.name,
      email: request.email,
      subject: request.subject,
      message: request.message,
      page_url: request.pageUrl || null,
    }).select('id').single();
    if (!error && (data as { id?: unknown } | null)?.id === id) return { state: 'stored', status: 'received', resendEmailId: null };
    insertError = error;
  } catch (error) {
    insertError = error;
  }

  if (isMissingSupabaseTableError(insertError)) return { state: 'not_configured' };
  if (insertError && isDefiniteSupabaseWriteRejection(insertError) && !isSupabaseUniqueViolation(insertError)) {
    console.error('Contact request was rejected by storage:', insertError);
    return { state: 'absent' };
  }
  if (insertError && !isSupabaseUniqueViolation(insertError)) {
    console.error('Contact request acknowledgement was unavailable:', insertError);
  }
  const readback = await readContactSubmission(id, request);
  // A duplicate id proves a row exists, so absence after it is a read anomaly.
  if (readback.state === 'absent' || readback.state === 'not_configured') return { state: 'unknown' };
  return readback;
};

export const markContactRequestEmailResult = async ({
  id,
  ok,
  resendEmailId,
}: {
  id: string;
  ok: boolean;
  resendEmailId?: string | null;
}): Promise<void> => {
  const supabase = getSupabaseServerClient();
  if (!getSupabaseServerConfigStatus().configured || !supabase) return;

  const { error } = await supabase.from('cardforge_contact_requests').update({
    status: ok ? 'emailed' : 'email_failed',
    resend_email_id: resendEmailId ?? null,
  }).eq('id', id);

  if (error && !isMissingSupabaseTableError(error)) {
    console.error('Failed to update contact request email status:', error);
  }
};

export const updateContactRequestStatus = async ({ id, status }: { id: string; status: 'received' | 'closed' }): Promise<{ id: string; status: 'received' | 'closed' }> => {
  const { data, error } = await requireContactStore().from('cardforge_contact_requests').update({ status }).eq('id', id).select('id,status').limit(1);
  if (error) throw new ContactRequestStoreError('Contact status outcome is unconfirmed. Read the exact request before any further write.');
  if (!Array.isArray(data)) throw new ContactRequestStoreError('Contact status acknowledgement could not be verified.');
  if (data.length === 0) throw new ContactRequestStoreError('The exact contact request was not found.', 404);
  if (data.length !== 1 || data[0]?.id !== id || data[0]?.status !== status) throw new ContactRequestStoreError('Exact contact status acknowledgement could not be verified.');
  return { id, status };
};
