import { describe, expect, it } from 'vitest';

import { resolveContributorScopes } from '@/features/contributor-access/model';

describe('owner-controlled core contributor grants', () => {
  const base = { isOwner: false, profileStatus: 'active' as const, canDraftCampaigns: false };

  it('keeps full core access by default and removes only the revoked grant', () => {
    expect(resolveContributorScopes(base)).toEqual(['assets.submit', 'assets.review', 'library.submit']);
    expect(resolveContributorScopes({ ...base, canReviewAssets: false })).toEqual(['assets.submit', 'library.submit']);
    expect(resolveContributorScopes({ ...base, canSubmitAssets: false, canReviewAssets: false, canSubmitLibrary: false })).toEqual([]);
  });

  it('grants nothing without an active profile', () => {
    expect(resolveContributorScopes({ ...base, profileStatus: 'suspended' })).toEqual([]);
  });
});
