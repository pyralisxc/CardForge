import { describe, expect, it } from 'vitest';

import {
  isClerkAuthConfigured,
  isExportEntitlementUnresolved,
  resolveAccountAccessMode,
  resolveAccountEntitlement,
} from '@/features/account/lib/accountEntitlement';

describe('accountEntitlement', () => {
  it('blocks export admission until account entitlement is authoritative, even before sign-in hydrates', () => {
    // The initial account state may say signed out/Free while a signed-in
    // Contributor entitlement is still being fetched; it is not export proof.
    expect(isExportEntitlementUnresolved({ authConfigured: true, entitlementStatus: 'loading' })).toBe(true);
    expect(isExportEntitlementUnresolved({ authConfigured: true, entitlementStatus: 'unavailable' })).toBe(true);
    expect(isExportEntitlementUnresolved({ authConfigured: true, entitlementStatus: 'ready' })).toBe(false);
    // Preserve the explicit local-development behavior without Clerk.
    expect(isExportEntitlementUnresolved({ authConfigured: false, entitlementStatus: 'loading' })).toBe(false);
  });

  it('detects Clerk only when both public and secret keys are configured', () => {
    expect(isClerkAuthConfigured({
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_123',
      CLERK_SECRET_KEY: 'sk_test_123',
    })).toBe(true);

    expect(isClerkAuthConfigured({
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_123',
    })).toBe(false);
  });

  it('falls back to environment access mode when real auth is not configured', () => {
    expect(resolveAccountEntitlement({
      authConfigured: false,
      isSignedIn: false,
      env: {
        NODE_ENV: 'development',
      },
    })).toMatchObject({
      accessMode: 'contributor',
      authConfigured: false,
      isSignedIn: false,
      ownerAccess: { isOwner: false, source: 'none' },
      source: 'environment',
    });
  });

  it('keeps signed-out Clerk visitors in free preview mode', () => {
    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: false,
      emailAddresses: [],
      publicMetadata: {},
      privateMetadata: {},
      env: {
        NODE_ENV: 'development',
      },
    })).toBe('free');
  });

  it('maps trusted Clerk private metadata to paid and Contributor export entitlements', () => {
    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['maker@example.com'],
      publicMetadata: {},
      privateMetadata: { cardforgeAccess: 'paid' },
      env: {},
    })).toBe('paid');

    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['contributor@example.com'],
      publicMetadata: {},
      privateMetadata: { cardforgeAccess: 'contributor' },
      env: {},
    })).toBe('contributor');
  });

  it('distinguishes Designer Pass from Creator Pass without granting contributor access', () => {
    expect(resolveAccountEntitlement({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['designer@example.com'],
      privateMetadata: {
        cardforgeAccess: 'paid',
        cardforgePaidPlan: 'designer',
        cardforgeStripeCustomerId: 'cus_designer',
      },
      env: {},
    })).toMatchObject({
      accessMode: 'paid',
      paidPlan: 'designer',
      commercialPlan: 'designer',
      authorities: { contributor: false, owner: false },
      canExportClean: true,
      copy: { modeLabel: 'Designer Pass active' },
    });
  });

  it('keeps a past_due Stripe plan only until its payment grace ends, then shows Free', () => {
    const privateMetadata = {
      cardforgeAccess: 'paid',
      cardforgeCommercialPlan: 'designer',
      cardforgeOwnerCommercialPlan: 'free',
      cardforgePaidPlan: 'designer',
      cardforgeStripeCustomerId: 'cus_due',
      cardforgeStripeSubscriptionId: 'sub_due',
      cardforgeStripeGraceEndsAt: '2026-12-15T00:00:00.000Z',
    };
    const read = (now: string) => resolveAccountEntitlement({
      authConfigured: true, isSignedIn: true, emailAddresses: ['due@example.com'], privateMetadata, env: {}, now,
    });
    expect(read('2026-12-14T23:59:59.000Z')).toMatchObject({ accessMode: 'paid', commercialPlan: 'designer', canExportClean: true });
    expect(read('2026-12-15T00:00:00.000Z')).toMatchObject({ accessMode: 'free', commercialPlan: 'free', paidPlan: null, canExportClean: false });
  });

  it('keeps an owner grant when the Stripe grace ends', () => {
    expect(resolveAccountEntitlement({
      authConfigured: true, isSignedIn: true, emailAddresses: ['due@example.com'], env: {}, now: '2026-12-20T00:00:00.000Z',
      privateMetadata: {
        cardforgeAccess: 'paid', cardforgeCommercialPlan: 'designer', cardforgeOwnerCommercialPlan: 'creator',
        cardforgePaidPlan: 'designer', cardforgeStripeGraceEndsAt: '2026-12-15T00:00:00.000Z',
      },
    })).toMatchObject({ accessMode: 'paid', commercialPlan: 'creator' });
  });

  it('keeps beta paid metadata active until the private metadata expiration date', () => {
    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['beta@example.com'],
      publicMetadata: {},
      privateMetadata: {
        cardforgeAccess: 'paid',
        cardforgeAccessExpiresAt: '2026-08-22T00:00:00.000Z',
      },
      env: {},
      now: '2026-05-22T00:00:00.000Z',
    })).toBe('paid');

    expect(resolveAccountEntitlement({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['beta@example.com'],
      publicMetadata: {},
      privateMetadata: {
        cardforgeAccess: 'paid',
        cardforgeAccessExpiresAt: '2026-08-22T00:00:00.000Z',
      },
      env: {},
      now: '2026-05-22T00:00:00.000Z',
    })).toMatchObject({
      accessMode: 'paid',
      accessExpiresAt: '2026-08-22T00:00:00.000Z',
      canExportClean: true,
    });
  });

  it('expires beta paid metadata after the private metadata expiration date', () => {
    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['beta@example.com'],
      publicMetadata: {},
      privateMetadata: {
        cardforgeAccess: 'paid',
        cardforgeAccessExpiresAt: '2026-05-01T00:00:00.000Z',
      },
      env: {},
      now: '2026-05-22T00:00:00.000Z',
    })).toBe('free');
  });

  it('does not trust public Clerk metadata for paid or Contributor entitlement', () => {
    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['maker@example.com'],
      publicMetadata: { cardforgeAccess: 'paid' },
      privateMetadata: {},
      env: {},
    })).toBe('free');

    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['contributor@example.com'],
      publicMetadata: { cardforgeAccess: 'contributor' },
      privateMetadata: {},
      env: {},
    })).toBe('free');
  });

  it('maps server email allowlists to paid and Contributor export entitlements', () => {
    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['maker@example.com'],
      publicMetadata: {},
      privateMetadata: {},
      env: {
        CARDFORGE_PAID_ACCOUNT_EMAILS: 'maker@example.com, other@example.com',
      },
    })).toBe('paid');

    expect(resolveAccountAccessMode({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['contributor@example.com'],
      publicMetadata: {},
      privateMetadata: {},
      env: {
        CARDFORGE_CONTRIBUTOR_ACCOUNT_EMAILS: 'contributor@example.com',
        CARDFORGE_PAID_ACCOUNT_EMAILS: 'contributor@example.com',
      },
    })).toBe('contributor');

  });

  it('returns full entitlement copy and capabilities for a paid account', () => {
    const entitlement = resolveAccountEntitlement({
      accountUserId: 'user_123',
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['maker@example.com'],
      publicMetadata: {},
      privateMetadata: {
        cardforgeAccess: 'paid',
        cardforgeStripeCustomerId: 'cus_123',
      },
      env: {},
    });

    expect(entitlement).toMatchObject({
      accessMode: 'paid',
      accountEmail: 'maker@example.com',
      accountUserId: 'user_123',
      authConfigured: true,
      canExportClean: true,
      hasStripeCustomer: true,
      isSignedIn: true,
      source: 'clerk',
    });
    expect(entitlement.capabilities.canExportClean).toBe(true);
    expect(entitlement.capabilities.canUseProjectFiles).toBe(true);
    expect(entitlement.copy.panelMessage).toContain('portable project files');
    expect(entitlement.copy.panelMessage).not.toContain('cloud set');
  });

  it('does not advertise retired durable CardForge cloud storage', () => {
    const entitlement = resolveAccountEntitlement({
      accountUserId: 'user_free',
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['free@example.com'],
      privateMetadata: {},
      env: {},
    });

    expect(entitlement.accessMode).toBe('free');
    expect(entitlement.capabilities.canUseProjectFiles).toBe(true);
    expect(entitlement.copy.projectFileGateMessage).toBeNull();
    expect(entitlement.capabilities).not.toHaveProperty('cloudSetLimit');
    expect(entitlement.copy.panelMessage).not.toContain('cloud');
  });

  it('keeps portable project access free without changing finished export access', () => {
    const entitlement = resolveAccountEntitlement({
      authConfigured: true,
      isSignedIn: false,
      env: {},
    });

    expect(entitlement.accessMode).toBe('free');
    expect(entitlement.capabilities.canUseProjectFiles).toBe(true);
    expect(entitlement.capabilities.canExportClean).toBe(false);
    expect(entitlement.copy.projectFileGateMessage).toBeNull();
  });

  it('separates billing-customer presence from plan and authority', () => {
    expect(resolveAccountEntitlement({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['founder@example.com'],
      privateMetadata: { cardforgeAccess: 'paid' },
      env: {},
    })).toMatchObject({
      hasStripeCustomer: false,
      commercialPlan: 'free',
      authorities: { contributor: false, owner: false },
      grants: [{ kind: 'creator-capabilities', source: 'temporary' }],
    });

    expect(resolveAccountEntitlement({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['contributor@example.com'],
      privateMetadata: {
        cardforgeAccess: 'contributor',
        cardforgeStripeCustomerId: 'cus_123',
      },
      env: {},
    })).toMatchObject({ hasStripeCustomer: true, commercialPlan: 'free', authorities: { contributor: true } });
  });

  it('elevates trusted owner access to contributor-grade export and tool capabilities', () => {
    const entitlement = resolveAccountEntitlement({
      authConfigured: true,
      isSignedIn: true,
      emailAddresses: ['owner@example.com'],
      privateMetadata: {},
      ownerAccess: {
        isOwner: true,
        source: 'clerk_private_metadata',
      },
      env: {},
    });

    expect(entitlement).toMatchObject({
      accessMode: 'contributor',
      commercialPlan: 'free',
      authorities: { contributor: true, owner: true },
      canExportClean: true,
      ownerAccess: {
        isOwner: true,
        source: 'clerk_private_metadata',
      },
    });
    expect(entitlement.capabilities.canUseProjectFiles).toBe(true);
  });
});
