import type {
  OwnerConnectedService,
  OwnerOperationsOverviewPayload,
  OwnerOperationsPayload,
  OwnerSiteControlPayload,
} from '@/features/owner/lib/ownerOperations';
import type { AnalyticsConfigurationStatus } from '@/features/analytics/client';
import { readApiErrorMessage } from '@/infrastructure/http/clientResponses';

export interface OwnerOperationsResponse {
  ownerAccess: {
    isOwner: boolean;
    source: string;
    email: string | null;
    userId: string | null;
  };
  integrationStatus: {
    publicationEnvironment?: 'production' | 'preview' | 'development';
    site: {
      publicAppUrl: string;
      configuredPublicAppUrl: string | null;
      usingLocalFallback: boolean;
      sitemapUrl: string;
      robotsUrl: string;
    };
    authConfigured: boolean;
    billing: {
      productAccessConfigured: boolean;
      supportConfigured: boolean;
      webhookConfigured: boolean;
      missing: string[];
    };
    supabase: {
      configured: boolean;
      missing: string[];
    };
    canonicalOwnerConfigured: boolean;
    analytics: AnalyticsConfigurationStatus;
    email: {
      contactMode: 'mailto' | 'ready_for_server_delivery';
      resendConfigured: boolean;
      fromConfigured: boolean;
      replyToConfigured: boolean;
      missing: string[];
    };
    connectedServices: OwnerConnectedService[];
  };
  overview: OwnerOperationsOverviewPayload;
}

export type OwnerPersonIdentityState = 'connected' | 'history_only' | 'account_only';

export interface OwnerPerson {
  id: string;
  email: string | null;
  name: string;
  identityState: OwnerPersonIdentityState;
  /** The account's plan: the best of Stripe, the Owner grant and the role. */
  plan: 'free' | 'creator' | 'designer';
  planSource: 'stripe' | 'grant' | 'role' | 'none';
  /** End date of the plan when it comes from a grant with one. */
  planEndsAt: string | null;
  /** What Stripe alone gives, and whether that subscription is set to end. */
  stripePlan: 'free' | 'creator' | 'designer';
  stripeEndsAtPeriodEnd: boolean;
  /** The Owner grant as set in People, with its own end date even after it passes. */
  ownerGrantPlan: 'free' | 'creator' | 'designer';
  ownerGrantEndsAt: string | null;
  /** The role gives Designer while a paid Stripe plan still renews: its cancel is pending. */
  roleBillingPending: boolean;
  contributorAuthority: boolean;
  isOwner: boolean;
  ownerSource: 'clerk_private_metadata' | 'environment' | 'none';
  createdAt: string | null;
  lastSignInAt: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  accountNote: string;
  profileStatus: 'invited' | 'active' | 'inactive' | 'suspended' | null;
  canDraftCampaigns: boolean;
  canEditRoadmap: boolean;
  canSubmitAssets: boolean;
  canReviewAssets: boolean;
  canSubmitLibrary: boolean;
  monthlySubmissionLimitOverride: number | null;
  monthlyPublishedRequirementOverride: number | null;
  contributorNote: string;
  submissions: {
    total: number;
    published: number;
    inReview: number;
  };
}

export interface OwnerPeoplePage {
  items: OwnerPerson[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    accounts: number;
    activeContributors: number;
    historyOnly: number;
    needsAttention: number;
  };
}

export const loadOwnerSiteControls = async (): Promise<OwnerSiteControlPayload> => {
  const response = await fetch('/api/owner/operations?scope=site', { cache: 'no-store' });
  if (!response.ok) throw new Error(await readApiErrorMessage(response, 'Unable to load site controls.'));
  return ((await response.json()) as { siteControls: OwnerSiteControlPayload }).siteControls;
};

export const updateOwnerOperations = async (
  body: Record<string, unknown>,
  fallback: string,
): Promise<OwnerOperationsPayload> => {
  const response = await fetch('/api/owner/operations', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(await readApiErrorMessage(response, fallback));
  return ((await response.json()) as { operations: OwnerOperationsPayload }).operations;
};

export const publishOwnerPresentation = async <T>(body: Record<string, unknown>, fallback: string): Promise<{
  value: T; receipt: import('@/features/owner/server/ownerSiteCommands').OwnerCommittedMutationReceipt; operations: OwnerOperationsPayload | null;
}> => {
  const response = await fetch('/api/owner/operations', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(await readApiErrorMessage(response, fallback));
  const result = await response.json();
  if (result.publication?.receipt?.committed !== true || !result.publication.value) throw new Error('Publication outcome is unknown. Reload and verify current state before another change.');
  return { ...result.publication, operations: result.operations ?? null };
};
