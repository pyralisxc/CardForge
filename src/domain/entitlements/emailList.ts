/** Parses a comma-separated environment email list into unique, lower-cased addresses. */
export const parseEmailList = (value?: string): string[] => (
  [...new Set((value || '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean))]
);
