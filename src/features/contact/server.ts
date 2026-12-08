export {
  buildContactRequestEmail,
  normalizeContactRequestInput,
  sendResendEmail,
} from './lib/emailOperations';
export {
  getContactRequests,
  getContactRequest,
  ContactRequestStoreError,
  markContactRequestEmailResult,
  readContactSubmission,
  recordContactSubmission,
  updateContactRequestStatus,
} from './server/contactRequestStore';
export type { ContactSubmissionRecord } from './server/contactRequestStore';
export type { ContactRequest } from './model/contactRequest';
export type { ContactRequest as ContactSubmission } from './lib/emailOperations';

export { ownerInboxReadInput, ownerInboxReadOutput, ownerInboxStatusInput, ownerInboxStatusResult } from './model/ownerInboxContract';
