import { describe, expect, it } from 'vitest';

import {
  isClerkAuthConfigured,
  isExportEntitlementUnresolved,
  resolveAccountEntitlement,
} from '@/features/account/lib/accountEntitlement';

// One plan per account: the strongest of the Stripe plan, an Owner grant, and
// the plan a role gives. These contracts guard what an account can export and
// whether anyone is asked to pay for a plan they already hold.

const NOW = '2027-01-10T00:00:00.000Z';

const signedIn = (privateMetadata: Record<string, unknown>, extra: Record<string, unknown> = {}) => resolveAccountEntitlement({
  accountUserId: 'user_1',
  authConfigured: true,
  isSignedIn: true,
  emailAddresses: ['maker@example.com'],
  privateMetadata,
  now: NOW,
  env: {},
  ...extra,
});

const stripe = (plan: 'creator' | 'designer', extra: Record<string, unknown> = {}) => ({
  cardforgePaidPlan: plan,
  cardforgeStripeSubscriptionId: 'sub_1',
  cardforgeStripeCustomerId: 'cus_1',
  ...extra,
});

describe('accountEntitlement', () => {
  it('blocks export admission until account entitlement is authoritative, even before sign-in hydrates', () => {
    expect(isExportEntitlementUnresolved({ authConfigured: true, entitlementStatus: 'loading' })).toBe(true);
    expect(isExportEntitlementUnresolved({ authConfigured: true, entitlementStatus: 'unavailable' })).toBe(true);
    expect(isExportEntitlementUnresolved({ authConfigured: true, entitlementStatus: 'ready' })).toBe(false);
    expect(isExportEntitlementUnresolved({ authConfigured: false, entitlementStatus: 'loading' })).toBe(false);
  });

  it('detects Clerk only when both public and secret keys are configured', () => {
    expect(isClerkAuthConfigured({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_123', CLERK_SECRET_KEY: 'sk_test_123' })).toBe(true);
    expect(isClerkAuthConfigured({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_123' })).toBe(false);
  });

  it('gives local development clean exports only through its one setting, and never when sign-in is configured', () => {
    expect(resolveAccountEntitlement({ authConfigured: false, env: {} })).toMatchObject({
      plan: 'free', planSource: 'none', role: null, canExportClean: false, source: 'local',
    });
    expect(resolveAccountEntitlement({
      authConfigured: false,
      env: { NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS: 'true' },
    })).toMatchObject({ plan: 'designer', planSource: 'local', role: null, canExportClean: true, source: 'local' });

    expect(signedIn({}, { env: { NEXT_PUBLIC_CARDFORGE_LOCAL_CLEAN_EXPORTS: 'true' } })).toMatchObject({
      plan: 'free', canExportClean: false, source: 'clerk',
    });
  });

  it('keeps signed-out visitors on Free whatever the metadata says', () => {
    expect(resolveAccountEntitlement({
      authConfigured: true,
      isSignedIn: false,
      privateMetadata: stripe('designer'),
      ownerAccess: { isOwner: true, source: 'clerk_private_metadata' },
      env: {},
    })).toMatchObject({ plan: 'free', role: null, canExportClean: false });
  });

  it('reads the Stripe plan only while a subscription is bound', () => {
    expect(signedIn(stripe('creator'))).toMatchObject({ plan: 'creator', planSource: 'stripe', canExportClean: true, hasStripeCustomer: true });
    expect(signedIn(stripe('designer'))).toMatchObject({ plan: 'designer', planSource: 'stripe' });
    expect(signedIn({ cardforgePaidPlan: 'designer' })).toMatchObject({ plan: 'free', canExportClean: false });
  });

  it('ignores the retired access fields so nothing old can grant a plan', () => {
    expect(signedIn({
      cardforgeAccess: 'contributor',
      cardforgeCommercialPlan: 'designer',
      cardforgeAccessExpiresAt: '2099-01-01T00:00:00.000Z',
    })).toMatchObject({ plan: 'free', role: null, canExportClean: false, authorities: { contributor: false, owner: false } });
  });

  it('does not trust public metadata for a plan or a role', () => {
    const input = {
      authConfigured: true,
      isSignedIn: true,
      privateMetadata: {},
      publicMetadata: { ...stripe('designer'), cardforgeAuthorityRoles: ['contributor'] },
      contributorStatus: 'active' as const,
      env: {},
    };
    expect(resolveAccountEntitlement(input)).toMatchObject({ plan: 'free', role: null });
  });

  it('keeps a past_due Stripe plan only until its payment grace ends', () => {
    expect(signedIn(stripe('creator', { cardforgeStripeGraceEndsAt: '2027-01-12T00:00:00.000Z' }))).toMatchObject({ plan: 'creator' });
    expect(signedIn(stripe('creator', { cardforgeStripeGraceEndsAt: '2027-01-09T00:00:00.000Z' }))).toMatchObject({ plan: 'free' });
  });

  it('reads an Owner grant until its end date and names that date', () => {
    const grant = signedIn({ cardforgeOwnerCommercialPlan: 'creator', cardforgeOwnerGrantEndsAt: '2027-03-03T12:00:00.000Z' });
    expect(grant).toMatchObject({ plan: 'creator', planSource: 'grant', planEndsAt: '2027-03-03T12:00:00.000Z' });
    expect(grant.copy.planLabel).toBe('Creator Pass, through March 3, 2027');

    expect(signedIn({ cardforgeOwnerCommercialPlan: 'creator', cardforgeOwnerGrantEndsAt: '2027-01-01T00:00:00.000Z' }))
      .toMatchObject({ plan: 'free', planEndsAt: null });
    expect(signedIn({ cardforgeOwnerCommercialPlan: 'designer' })).toMatchObject({ plan: 'designer', planSource: 'grant', planEndsAt: null });
  });

  it('takes the strongest of Stripe, grant and role, so a grant survives a lapsed payment', () => {
    expect(signedIn({
      ...stripe('creator', { cardforgeStripeGraceEndsAt: '2027-01-01T00:00:00.000Z' }),
      cardforgeOwnerCommercialPlan: 'creator',
    })).toMatchObject({ plan: 'creator', planSource: 'grant' });

    expect(signedIn({ ...stripe('creator'), cardforgeOwnerCommercialPlan: 'designer' }))
      .toMatchObject({ plan: 'designer', planSource: 'grant', planSources: { stripe: 'creator', grant: 'designer', role: 'free' } });
  });

  it('gives Designer and the Contributor tag only to an active Contributor', () => {
    const roles = { cardforgeAuthorityRoles: ['contributor'] };
    expect(signedIn(roles, { contributorStatus: 'active' })).toMatchObject({
      plan: 'designer', planSource: 'role', role: 'contributor', libraryAccess: 'contributor', canExportClean: true,
    });
    for (const status of ['invited', 'inactive', 'suspended'] as const) {
      expect(signedIn(roles, { contributorStatus: status })).toMatchObject({
        plan: 'free', role: null, libraryAccess: 'free', canExportClean: false, authorities: { contributor: true },
      });
    }
    // A Suspended Contributor keeps a plan they pay for, but not the role's tools or Designer.
    expect(signedIn({ ...roles, ...stripe('creator') }, { contributorStatus: 'suspended' }))
      .toMatchObject({ plan: 'creator', planSource: 'stripe', role: null, libraryAccess: 'paid' });
  });

  it('shows the Owner as Designer Pass with an Owner tag', () => {
    const owner = signedIn({}, { ownerAccess: { isOwner: true, source: 'clerk_private_metadata' } });
    expect(owner).toMatchObject({ plan: 'designer', planSource: 'role', role: 'owner', authorities: { owner: true }, canExportClean: true });
    expect(owner.copy.modeLabel).toBe('Designer Pass · Owner');
  });

  it('keeps portable project files free and does not advertise retired cloud storage', () => {
    const entitlement = signedIn({});
    expect(entitlement.plan).toBe('free');
    expect(entitlement.capabilities.canUseProjectFiles).toBe(true);
    expect(entitlement.capabilities.canExportClean).toBe(false);
    expect(entitlement.copy.projectFileGateMessage).toBeNull();
    expect(entitlement.capabilities).not.toHaveProperty('cloudSetLimit');
    expect(entitlement.copy.panelMessage).not.toContain('cloud');
  });
});
