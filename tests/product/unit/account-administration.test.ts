import { describe, expect, it } from 'vitest';

import {
  buildOwnerAccountMetadataPatch,
  mapOwnerAccountSummary,
  normalizeOwnerAccountRoleInput,
  resolveAccountEntitlement,
} from '@/features/account/server';

const role = (input: Record<string, unknown>) => {
  const result = normalizeOwnerAccountRoleInput(input);
  if (!result.ok) throw new Error(result.message);
  return result.value;
};

describe('account administration', () => {
  it('normalizes an Owner grant, its end date and the roles', () => {
    expect(normalizeOwnerAccountRoleInput({
      commercialPlan: 'designer', grantEndsAt: '2027-03-03', contributor: true, owner: true, note: '  trusted collaborator ',
    })).toEqual({ ok: true, value: {
      commercialPlan: 'designer', grantEndsAt: '2027-03-03T23:59:59.999Z', contributor: true, owner: true, note: 'trusted collaborator',
    } });
    // A Free grant has no end date to keep.
    expect(role({ commercialPlan: 'free', grantEndsAt: '2027-03-03' }).grantEndsAt).toBeNull();
    expect(normalizeOwnerAccountRoleInput({ commercialPlan: 'enterprise' })).toEqual({
      ok: false, message: 'Choose Free, Creator Pass or Designer Pass for the grant.',
    });
    expect(normalizeOwnerAccountRoleInput({ commercialPlan: 'creator', grantEndsAt: 'next spring' })).toMatchObject({ ok: false });
  });

  it('writes only the grant and roles, clears retired fields, and never touches Stripe fields', () => {
    const patch = buildOwnerAccountMetadataPatch({
      existingMetadata: { cardforgeStripeCustomerId: 'cus_123', cardforgePaidPlan: 'creator', cardforgeAuthorityRoles: ['other'] },
      input: role({ commercialPlan: 'designer', contributor: true, owner: true, note: 'Lead tester' }),
    });
    expect(patch).toMatchObject({
      cardforgeOwnerCommercialPlan: 'designer',
      cardforgeOwnerGrantEndsAt: null,
      cardforgeAuthorityRoles: ['other', 'contributor'],
      cardforgeRole: 'owner',
      cardforgeOwnerNote: 'Lead tester',
      cardforgeAccess: null,
      cardforgeCommercialPlan: null,
      cardforgeAccessExpiresAt: null,
    });
    for (const stripeField of ['cardforgeStripeCustomerId', 'cardforgeStripeSubscriptionId', 'cardforgePaidPlan']) {
      expect(patch).not.toHaveProperty(stripeField);
    }
  });

  it('clears the Owner role with an empty value Clerk will keep', () => {
    expect(buildOwnerAccountMetadataPatch({
      existingMetadata: { cardforgeRole: 'owner' },
      input: role({ commercialPlan: 'free', contributor: false, owner: false, note: '' }),
    })).toMatchObject({ cardforgeRole: '', cardforgeOwnerCommercialPlan: 'free' });
  });

  it('a retired temporary paid flag gives nothing once People saves the account', () => {
    const existingMetadata = { cardforgeAccess: 'paid', cardforgeAccessExpiresAt: '2099-01-01T00:00:00Z' };
    const patch = buildOwnerAccountMetadataPatch({ existingMetadata, input: role({ commercialPlan: 'free' }) });
    const merged = Object.fromEntries(Object.entries({ ...existingMetadata, ...patch }).filter(([, value]) => value !== null));
    expect(resolveAccountEntitlement({ authConfigured: true, isSignedIn: true, privateMetadata: merged, env: {} }))
      .toMatchObject({ plan: 'free', canExportClean: false });
  });

  it('maps Clerk users into safe owner account summaries, keeping a passed grant end visible', () => {
    expect(mapOwnerAccountSummary({
      id: 'user_123',
      firstName: 'Ada',
      lastName: 'Lovelace',
      createdAt: 1_768_000_000_000,
      lastSignInAt: null,
      emailAddresses: [{ emailAddress: 'ada@example.test' }],
      privateMetadata: {
        cardforgeRole: 'owner',
        cardforgeStripeCustomerId: 'cus_123',
        cardforgeStripeSubscriptionId: 'sub_123',
        cardforgePaidPlan: 'creator',
        cardforgeStripeEndsAtPeriodEnd: true,
        cardforgeOwnerCommercialPlan: 'creator',
        cardforgeOwnerGrantEndsAt: '2026-01-01T00:00:00.000Z',
      },
      publicMetadata: { ignored: true },
    }, new Date('2026-06-01T00:00:00.000Z'))).toEqual({
      id: 'user_123',
      email: 'ada@example.test',
      name: 'Ada Lovelace',
      ownerCommercialPlan: 'creator',
      ownerGrantEndsAt: '2026-01-01T00:00:00.000Z',
      stripePlan: 'creator',
      contributorAuthority: false,
      isOwner: true,
      createdAt: '2026-01-09T23:06:40.000Z',
      lastSignInAt: null,
      stripeCustomerId: 'cus_123',
      stripeSubscriptionId: 'sub_123',
      stripeEndsAtPeriodEnd: true,
      note: '',
    });
  });
});
