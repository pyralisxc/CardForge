// Owner and contributor grants match on email, so only addresses Clerk has
// verified may count. Unverified or unknown verification fails closed.
export interface ClerkEmailLike {
  emailAddress: string;
  verification?: { status?: string | null } | null;
}

export const isVerifiedEmail = (address: ClerkEmailLike | null | undefined): boolean =>
  address?.verification?.status === 'verified';

export const verifiedEmailAddresses = (addresses: readonly ClerkEmailLike[] | null | undefined): string[] =>
  (addresses ?? []).filter(isVerifiedEmail).map((address) => address.emailAddress).filter(Boolean);

/** The account's primary email (for billing), never an arbitrary first entry. */
export const primaryEmailAddress = (user: {
  primaryEmailAddress?: { emailAddress: string } | null;
} | null | undefined): string | null => user?.primaryEmailAddress?.emailAddress || null;
