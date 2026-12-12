import { RetainedReleaseReadError } from '@/features/plugin-distribution/server';
import { StudioDocumentStoreError } from '@/features/studio-documents/server';
import { OwnerPeopleOperationError } from './ownerPeopleOperations';
import { ContactRequestStoreError } from '@/features/contact/server';
import 'server-only';

import { PipelineStoreError, PipelineRegistryCommandError } from '@/features/pipeline/server';

import { AccountToolAccessError } from '@/features/account/server';
import { BusinessIdentityStoreError } from '@/features/business-identity/server';
import { LegalDocumentStoreError } from '@/features/legal/server';
import { McpUsageStoreError } from '@/features/mcp-usage/server';
import {
  FounderProfileStoreError,
  PublicSiteConfigurationStoreError,
  PublicSiteStoreError,
  SiteMediaStoreError,
} from '@/features/public-site/server';
import { ExperienceSettingsStoreError } from '@/features/experience-settings/server';
import { RoadmapStoreError } from '@/features/roadmap/server';
import { WebsiteEditionStoreError } from '@/features/public-site/server/websiteEditionStore';
import { RateLimitExceededError, RateLimitUnavailableError } from '@/infrastructure/security/abuseProtection';
import { describeAgentBoundaryFailure } from '@/shared/boundaryFailure';
import { scheduleOperationalErrorReport } from '@/infrastructure/observability/operationalAlerts';

const isSafeOwnerMcpError = (error: unknown): error is Error => (
  error instanceof RetainedReleaseReadError
  || error instanceof StudioDocumentStoreError
  || error instanceof OwnerPeopleOperationError
  || error instanceof ContactRequestStoreError
  || error instanceof AccountToolAccessError
  || error instanceof PipelineStoreError
  || error instanceof PipelineRegistryCommandError
  || error instanceof BusinessIdentityStoreError
  || error instanceof LegalDocumentStoreError
  || error instanceof McpUsageStoreError
  || error instanceof FounderProfileStoreError
  || error instanceof PublicSiteConfigurationStoreError
  || error instanceof PublicSiteStoreError
  || error instanceof SiteMediaStoreError
  || error instanceof WebsiteEditionStoreError
  || error instanceof ExperienceSettingsStoreError
  || error instanceof RoadmapStoreError
  || error instanceof RateLimitExceededError
  || error instanceof RateLimitUnavailableError
);

export const createOwnerMcpToolError = (error: unknown) => {
  const message = isSafeOwnerMcpError(error)
    ? error.message
    : 'CardForge Owner could not complete that action.';
  if (!isSafeOwnerMcpError(error)) {
    console.error('CardForge Owner MCP tool failed:', error);
    // Known boundary errors are expected answers; only unexpected failures alert.
    scheduleOperationalErrorReport({
      source: 'mcp',
      code: `mcp_tool_unexpected_${error instanceof Error ? error.name : 'Error'}`,
      route: '/mcp/owner',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
    _meta: {
      'cardforge/boundaryFailure': describeAgentBoundaryFailure(error),
    },
  };
};
