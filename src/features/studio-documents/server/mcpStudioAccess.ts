import 'server-only';

import { auth } from '@clerk/nextjs/server';

import {
  AccountToolAccessError,
  getAccountToolAccessForUserId,
} from '@/features/account/server';
import {
  getContributorCapabilities,
  readContributorCapabilities,
  type ContributorAccessProjection,
  type ContributorScope,
} from '@/features/contributor-access/server';
import { memoizeForAgentToolCall } from '@/features/mcp-usage/server';
import type { StudioAgentAccess } from './studioAgentAccess';

export interface McpStudioAccess extends StudioAgentAccess {
  contribution: ContributorAccessProjection;
  isContributor: boolean;
  scopes: ContributorScope[];
}

/** The OAuth-linked CardForge account, resolved once per agent tool call. */
const getMcpOAuthAccount = () => memoizeForAgentToolCall('mcp-oauth-account', async () => {
  const clerkAuth = await auth({ acceptsToken: 'oauth_token' });
  if (!clerkAuth.userId) {
    throw new AccountToolAccessError('A linked CardForge account is required.', 401);
  }
  return getAccountToolAccessForUserId(clerkAuth.userId);
});

export const getMcpStudioAccess = async (): Promise<McpStudioAccess> => {
  const account = await getMcpOAuthAccount();
  const contribution = await getContributorCapabilities(account);
  return {
    ...account,
    contribution,
    isContributor: contribution.active,
    scopes: [...contribution.scopes],
  };
};

/** OAuth/account/profile inspection without the mutation enrollment path. */
export const getMcpStudioReadAccess = async (): Promise<McpStudioAccess> => {
  const account = await getMcpOAuthAccount();
  const contribution = await readContributorCapabilities(account);
  return { ...account, contribution, isContributor: contribution.active, scopes: [...contribution.scopes] };
};
