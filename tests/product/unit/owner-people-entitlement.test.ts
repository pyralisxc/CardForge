import { beforeEach, describe, expect, it, vi } from 'vitest';

// Owner > People is the one place that writes an Owner grant or a role. These
// contracts guard billing harm: a payer who gets a role that includes Designer
// stops renewing at the end of the paid month, never twice, and a Stripe
// failure never takes the role back.

const state = vi.hoisted(() => ({
  locked: false,
  failWrite: false,
  updates: vi.fn(),
  updateProfile: vi.fn(),
  upsertProfile: vi.fn(),
  profile: null as Record<string, unknown> | null,
  metadata: {} as Record<string, unknown>,
  billing: { state: 'clear', blocking: [], endingSubscriptions: [], openSubscriptions: [] } as Record<string, unknown>,
  stripeUpdate: vi.fn(),
}));

vi.mock('@clerk/nextjs/server', () => ({
  clerkClient: async () => ({
    users: {
      getUser: async (id: string) => ({
        id,
        firstName: 'Fixture',
        lastName: null,
        emailAddresses: [],
        privateMetadata: state.metadata,
        publicMetadata: {},
      }),
      updateUserMetadata: async (_id: string, patch: { privateMetadata: Record<string, unknown> }) => {
        if (state.failWrite) throw new Error('Clerk unavailable');
        state.updates(patch);
        // Clerk merges a patch, and a null value removes the key.
        const merged: Record<string, unknown> = { ...state.metadata };
        for (const [key, value] of Object.entries(patch.privateMetadata)) {
          if (value === null) delete merged[key]; else merged[key] = value;
        }
        state.metadata = merged;
      },
    },
  }),
}));

vi.mock('@/features/billing/server', () => ({
  acquireBillingEntitlementLock: async () => {
    if (state.locked) return null;
    state.locked = true;
    return 'lease';
  },
  releaseBillingEntitlementLock: async () => {
    state.locked = false;
  },
  discoverAccountBilling: async () => state.billing,
}));

vi.mock('@/features/billing/server/stripeClient', () => ({
  createStripeClient: () => ({ subscriptions: { update: state.stripeUpdate } }),
}));

vi.mock('@/features/account/server', async () => ({
  ...(await import('@/features/account/server/accountAdministration')),
  ...(await import('@/features/account/lib/accountEntitlement')),
}));

vi.mock('@/features/contributor-access/server', async () => ({
  ...(await import('@/features/contributor-access/server/profileStore')),
  CONTRIBUTOR_PROFILE_STATUSES: ['active', 'inactive', 'suspended', 'invited'],
  fetchContributorProfileRows: async () => state.profile ? [state.profile] : [],
  updateContributorProfileControl: state.updateProfile,
  upsertContributorProfile: state.upsertProfile,
}));

vi.mock('@/features/owner/lib/serverOwnerAccess', () => ({
  getCurrentOwnerAccess: async () => ({ isOwner: true, userId: 'owner_one', email: 'owner@example.test' }),
}));

vi.mock('@/features/owner/server/ownerActivityStore', () => ({
  recordOwnerActivity: async () => true,
}));

import { updateOwnerPerson } from '@/features/owner/server/ownerPeopleOperations';

const paidPlan = (id: string, status = 'active', purpose = 'product_access') => ({
  id, customerId: 'cus_one', status, endsAtPeriodEnd: false, livemode: false, purpose, offering: purpose === 'product_access' ? 'creator_pass' : 'support_monthly',
});

const makeContributor = () => updateOwnerPerson({
  userId: 'user_one',
  account: { commercialPlan: 'free', contributor: true, owner: false, note: '' },
  contributor: { status: 'active' },
});

beforeEach(() => {
  vi.clearAllMocks();
  state.locked = false;
  state.failWrite = false;
  state.profile = null;
  state.billing = { state: 'clear', blocking: [], endingSubscriptions: [], openSubscriptions: [] };
  state.stripeUpdate.mockResolvedValue({});
  state.metadata = {
    cardforgeStripeCustomerId: 'cus_one',
    cardforgeStripeSubscriptionId: 'sub_creator',
    cardforgePaidPlan: 'creator',
  };
});

describe('Owner People writes grants and roles', () => {
  it('saves an Owner grant with its end date and never touches the Stripe plan', async () => {
    await updateOwnerPerson({ userId: 'user_one', account: { commercialPlan: 'designer', grantEndsAt: '2027-03-03', contributor: false, owner: false, note: '' } });
    expect(state.metadata).toMatchObject({
      cardforgeOwnerCommercialPlan: 'designer',
      cardforgeStripeSubscriptionId: 'sub_creator',
      cardforgePaidPlan: 'creator',
    });
    expect(String(state.metadata.cardforgeOwnerGrantEndsAt)).toMatch(/^2027-03-03/);
    expect(state.stripeUpdate).not.toHaveBeenCalled();
    expect(state.locked).toBe(false);
  });

  it('removes a grant without cancelling the paid plan', async () => {
    state.metadata = { ...state.metadata, cardforgeOwnerCommercialPlan: 'designer' };
    await updateOwnerPerson({ userId: 'user_one', account: { commercialPlan: 'free', contributor: false, owner: false, note: '' } });
    expect(state.metadata).toMatchObject({ cardforgeOwnerCommercialPlan: 'free', cardforgePaidPlan: 'creator' });
    expect(state.stripeUpdate).not.toHaveBeenCalled();
  });

  it('revokes only the Contributor role and keeps the grant, Stripe fields, Owner flag and note', async () => {
    state.metadata = { ...state.metadata, cardforgeRole: 'owner', cardforgeOwnerCommercialPlan: 'designer',
      cardforgeAuthorityRoles: ['contributor', 'other'], cardforgeOwnerNote: 'keep', cardforgeAccess: 'contributor' };
    state.profile = { clerk_user_id: 'user_one', status: 'active' };
    await updateOwnerPerson({ userId: 'user_one', action: 'revoke' });
    expect(state.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ status: 'inactive' }));
    expect(state.metadata).toMatchObject({ cardforgeRole: 'owner', cardforgeAuthorityRoles: ['other'],
      cardforgeOwnerCommercialPlan: 'designer', cardforgeStripeSubscriptionId: 'sub_creator', cardforgeOwnerNote: 'keep' });
    expect(state.metadata).not.toHaveProperty('cardforgeAccess');
    expect(state.stripeUpdate).not.toHaveBeenCalled();
  });

  it('pauses a profile without rewriting an unchanged account', async () => {
    state.metadata = { cardforgeAuthorityRoles: ['contributor'], cardforgeOwnerCommercialPlan: 'free', cardforgeOwnerNote: '' };
    state.profile = { clerk_user_id: 'user_one', status: 'active' };
    await updateOwnerPerson({ userId: 'user_one', account: { commercialPlan: 'free', contributor: true, owner: false, note: '' },
      contributor: { status: 'suspended' } });
    expect(state.updates).not.toHaveBeenCalled();
    expect(state.updateProfile).toHaveBeenCalledWith(expect.objectContaining({ status: 'suspended' }));
  });

  it('sets a payer\'s plan to end at the end of the paid month when they become an active Contributor', async () => {
    state.billing = { state: 'live', blocking: [paidPlan('sub_creator'), paidPlan('sub_support', 'active', 'creator_support')],
      endingSubscriptions: [], openSubscriptions: [] };
    const result = await makeContributor();
    expect(state.metadata).toMatchObject({ cardforgeAuthorityRoles: ['contributor'] });
    // Only the plan subscription stops renewing; a support subscription is theirs.
    expect(state.stripeUpdate).toHaveBeenCalledExactlyOnceWith(
      'sub_creator',
      { cancel_at_period_end: true },
      { idempotencyKey: expect.stringMatching(/^cardforge-role-designer-end:sub_creator:/) },
    );
    expect(result.roleBilling).toEqual({ outcome: 'scheduled', subscriptionIds: ['sub_creator'] });
    expect(result.warnings).toEqual([]);
  });

  it('keeps the role and reports a pending cancel when Stripe fails', async () => {
    state.billing = { state: 'live', blocking: [paidPlan('sub_creator')], endingSubscriptions: [], openSubscriptions: [] };
    state.stripeUpdate.mockRejectedValue(new Error('Stripe unavailable'));
    const result = await makeContributor();
    expect(state.metadata).toMatchObject({ cardforgeAuthorityRoles: ['contributor'] });
    expect(result.roleBilling).toMatchObject({ outcome: 'pending' });
    expect(result.warnings.join(' ')).toContain('Retry the cancel from People');
    expect(state.locked).toBe(false);
  });

  it('keeps the role and reports a pending cancel when Stripe cannot be read', async () => {
    state.billing = { state: 'unknown', blocking: [], endingSubscriptions: [], openSubscriptions: [] };
    const result = await makeContributor();
    expect(state.metadata).toMatchObject({ cardforgeAuthorityRoles: ['contributor'] });
    expect(result.roleBilling).toMatchObject({ outcome: 'pending' });
    expect(state.stripeUpdate).not.toHaveBeenCalled();
  });

  it('cancels only on the change into the role, never on a later save of an existing Contributor', async () => {
    state.metadata = { ...state.metadata, cardforgeAuthorityRoles: ['contributor'], cardforgeOwnerCommercialPlan: 'free', cardforgeOwnerNote: '' };
    state.profile = { clerk_user_id: 'user_one', status: 'active' };
    state.billing = { state: 'live', blocking: [paidPlan('sub_creator')], endingSubscriptions: [], openSubscriptions: [] };
    const result = await makeContributor();
    expect(state.stripeUpdate).not.toHaveBeenCalled();
    expect(result.roleBilling).toBeNull();
  });

  it('does not cancel for an Invited Contributor, who gets no Designer yet', async () => {
    state.billing = { state: 'live', blocking: [paidPlan('sub_creator')], endingSubscriptions: [], openSubscriptions: [] };
    await updateOwnerPerson({ userId: 'user_one', account: { commercialPlan: 'free', contributor: true, owner: false, note: '' },
      contributor: { status: 'invited' } });
    expect(state.stripeUpdate).not.toHaveBeenCalled();
  });

  it('retries a pending cancel from People only while the role gives Designer', async () => {
    state.billing = { state: 'live', blocking: [paidPlan('sub_creator')], endingSubscriptions: [], openSubscriptions: [] };
    await expect(updateOwnerPerson({ userId: 'user_one', action: 'end_role_billing' })).rejects.toMatchObject({ status: 400 });
    expect(state.stripeUpdate).not.toHaveBeenCalled();

    state.metadata = { ...state.metadata, cardforgeAuthorityRoles: ['contributor'] };
    state.profile = { clerk_user_id: 'user_one', status: 'active' };
    const result = await updateOwnerPerson({ userId: 'user_one', action: 'end_role_billing' });
    expect(result.roleBilling).toEqual({ outcome: 'scheduled', subscriptionIds: ['sub_creator'] });
    expect(state.updates).not.toHaveBeenCalled();
  });

  it('refuses an Owner write while a Stripe sync holds the account', async () => {
    state.locked = true;
    await expect(makeContributor()).rejects.toMatchObject({ status: 409, code: 'owner_operations_conflict' });
    expect(state.updates).not.toHaveBeenCalled();
    expect(state.stripeUpdate).not.toHaveBeenCalled();
  });

  it('releases its lock without reporting success, and cancels nothing, after a Clerk failure', async () => {
    state.failWrite = true;
    state.billing = { state: 'live', blocking: [paidPlan('sub_creator')], endingSubscriptions: [], openSubscriptions: [] };
    await expect(makeContributor()).rejects.toThrow('Clerk unavailable');
    expect(state.locked).toBe(false);
    expect(state.stripeUpdate).not.toHaveBeenCalled();
  });
});
