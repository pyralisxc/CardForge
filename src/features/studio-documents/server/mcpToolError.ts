import { MarketingContentStoreError } from '@/features/marketing-content/server';
import 'server-only';
import { PipelineRegistryCommandError, PipelineStoreError, RevisionDeleteError } from '@/features/pipeline/server';

import { AccountToolAccessError } from '@/features/account/server';
import { ContributorAccessError } from '@/features/contributor-access/server';
import { McpUsageStoreError } from '@/features/mcp-usage/server';
import { PersonalLibraryStoreError } from '@/features/personal-library/server';
import { RenderCapacityError } from '@/features/render-artifacts/server';
import { ProjectStorageProviderError } from '@/features/project/server';
import { RoadmapStoreError } from '@/features/roadmap/server';
import { StudioDocumentStoreError } from './StudioDocumentStoreError';
import {
  RateLimitExceededError,
  RateLimitUnavailableError,
} from '@/infrastructure/security/abuseProtection';
import { describeAgentBoundaryFailure } from '@/shared/boundaryFailure';
import { scheduleOperationalErrorReport } from '@/infrastructure/observability/operationalAlerts';

const isSafeMcpError = (error: unknown): error is Error => (
  error instanceof MarketingContentStoreError
  || error instanceof PipelineRegistryCommandError
  || error instanceof PipelineStoreError
  || error instanceof RevisionDeleteError
  || error instanceof AccountToolAccessError
  || error instanceof ContributorAccessError
  || error instanceof StudioDocumentStoreError
  || error instanceof RoadmapStoreError
  || error instanceof RateLimitExceededError
  || error instanceof RateLimitUnavailableError
  || error instanceof McpUsageStoreError
  || error instanceof PersonalLibraryStoreError
  || error instanceof ProjectStorageProviderError
  || error instanceof RenderCapacityError
);

export const createMcpToolError = (error: unknown) => {
  const message = isSafeMcpError(error)
    ? error.message
    : 'CardForge could not complete that action.';
  if (!isSafeMcpError(error)) {
    console.error('CardForge MCP tool failed:', error);
    // Known boundary errors are expected answers; only unexpected failures alert.
    scheduleOperationalErrorReport({
      source: 'mcp',
      code: `mcp_tool_unexpected_${error instanceof Error ? error.name : 'Error'}`,
      route: '/mcp',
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
