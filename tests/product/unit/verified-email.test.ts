import { describe, expect, it } from 'vitest';

import { primaryEmailAddress, resolveOwnerAccess, verifiedEmailAddresses } from '@/domain/entitlements';
import { hasEnvironmentContributorGrant } from '@/features/account/lib/accountEntitlement';

const addr = (emailAddress: string, status?: string) => ({ emailAddress, verification: status ? { status } : null });

describe('verified email trust', () => {
  it('keeps only verified addresses and fails closed when verification is missing', () => {
    expect(verifiedEmailAddresses([addr('a@x.com', 'verified'), addr('b@x.com', 'unverified'), addr('c@x.com')])).toEqual(['a@x.com']);
    expect(verifiedEmailAddresses(undefined)).toEqual([]);
  });

  it('does not grant owner or contributor from an unverified email', () => {
    const env = { CARDFORGE_OWNER_ACCOUNT_EMAILS: 'owner@x.com' };
    const emails = (list: ReturnType<typeof addr>[]) => verifiedEmailAddresses(list);
    expect(resolveOwnerAccess({ authConfigured: true, isSignedIn: true, emailAddresses: emails([addr('owner@x.com', 'unverified')]), env }).isOwner).toBe(false);
    expect(resolveOwnerAccess({ authConfigured: true, isSignedIn: true, emailAddresses: emails([addr('owner@x.com', 'verified')]), env }).isOwner).toBe(true);
    expect(hasEnvironmentContributorGrant(emails([addr('c@x.com', 'unverified')]), { CARDFORGE_CONTRIBUTOR_ACCOUNT_EMAILS: 'c@x.com' } as never)).toBe(false);
  });

  it('uses the primary email, not the first entry', () => {
    expect(primaryEmailAddress({ primaryEmailAddress: { emailAddress: 'primary@x.com' } })).toBe('primary@x.com');
    expect(primaryEmailAddress({ primaryEmailAddress: null })).toBeNull();
  });
});
