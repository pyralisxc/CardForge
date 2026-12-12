import {
  agentLimitSubjectFromAccess,
  limitAgentToolCalls,
  memoizeForAgentToolCall,
  type AgentLimitedAccess,
} from '@/features/mcp-usage/server';

/**
 * Put every tool on this server behind the per-plan agent limiter. The limiter
 * resolves identity with the read path (no profile enrollment) and the tool
 * reuses that same resolution within the call.
 */
export const applyAgentToolLimits = <Options extends {
  server: object;
  getReadAccess: () => Promise<AgentLimitedAccess>;
  toolError: (error: unknown) => unknown;
}>(options: Options): Options => {
  const getReadAccess = (() => memoizeForAgentToolCall('mcp-read-access', options.getReadAccess)) as Options['getReadAccess'];
  limitAgentToolCalls(options.server, {
    resolveSubject: async () => agentLimitSubjectFromAccess(await getReadAccess()),
    toolError: options.toolError,
  });
  return { ...options, getReadAccess };
};
