import { AsyncLocalStorage } from 'node:async_hooks';

import type { AccessMode, PaidPlan } from '@/domain/entitlements';
import {
  agentToolWeight,
  getAgentRateLimits,
  resolveAgentRateTier,
  type AgentRateTier,
} from '@/features/mcp-usage/lib/mcpUsage';
import { RateLimitExceededError } from '@/infrastructure/security/abuseProtection';

import { consumeAgentToolBudget } from './agentToolBudget';

export interface AgentToolSubject {
  userId: string;
  tier: AgentRateTier;
}

export interface AgentLimitedAccess {
  user: { id: string };
  isOwner?: boolean;
  entitlement?: { accessMode?: AccessMode | null; paidPlan?: PaidPlan | null };
}

/** Plan tier for the per-plan agent limits, derived from the server-resolved account entitlement. */
export const agentLimitSubjectFromAccess = (access: AgentLimitedAccess): AgentToolSubject => ({
  userId: access.user.id,
  tier: resolveAgentRateTier({
    accessMode: access.entitlement?.accessMode,
    isOwner: access.isOwner,
    paidPlan: access.entitlement?.paidPlan,
  }),
});

interface AgentToolCallContext {
  toolName: string;
  tier: AgentRateTier | null;
  memo: Map<string, Promise<unknown>>;
}

const agentToolCalls = new AsyncLocalStorage<AgentToolCallContext>();

/** Share one resolution (for example the OAuth account lookup) across a single tool call. */
export const memoizeForAgentToolCall = <Value>(key: string, load: () => Promise<Value>): Promise<Value> => {
  const context = agentToolCalls.getStore();
  if (!context) return load();
  const existing = context.memo.get(key);
  if (existing) return existing as Promise<Value>;
  const pending = load();
  context.memo.set(key, pending);
  pending.catch(() => {
    if (context.memo.get(key) === pending) context.memo.delete(key);
  });
  return pending;
};

/** The limit tier resolved for the tool call in progress, or null outside an agent tool call. */
export const currentAgentRateTier = (): AgentRateTier | null => agentToolCalls.getStore()?.tier ?? null;

const limitReachedMessage = (tier: AgentRateTier): string => (
  tier === 'free' || tier === 'creator'
    ? 'You have reached this hour’s limit for assistant actions on your CardForge plan. Wait a while and try again, or choose a plan with more room.'
    : 'You have reached this hour’s limit for assistant actions on your CardForge account. Wait a while and try again.'
);

export const chargeAgentToolCall = async ({
  toolName,
  subject,
  consume = consumeAgentToolBudget,
}: {
  toolName: string;
  subject: AgentToolSubject;
  consume?: typeof consumeAgentToolBudget;
}): Promise<void> => {
  const limits = getAgentRateLimits(subject.tier);
  const result = await consume({
    action: 'agent-tool-units',
    identity: subject.userId,
    limit: limits.actionUnitsPerHour,
    units: agentToolWeight(toolName),
  });
  if (!result.allowed) {
    throw new RateLimitExceededError(limitReachedMessage(subject.tier), result.retryAfterSeconds, {
      resource: 'agent_actions',
      maximum: limits.actionUnitsPerHour,
      unit: 'action_units_per_hour',
    });
  }
};

type ToolHandler = (...args: unknown[]) => unknown;
interface ToolRegistrar {
  registerTool: (name: string, config: unknown, handler: ToolHandler) => unknown;
}

/**
 * Route every tool registered on this MCP server through the per-plan hourly
 * limiter before the tool runs. Applied once per server so a tool cannot be
 * added without passing the limiter.
 */
export const limitAgentToolCalls = <Server extends object>(
  server: Server,
  {
    resolveSubject,
    toolError,
    charge = chargeAgentToolCall,
  }: {
    resolveSubject: () => Promise<AgentToolSubject>;
    toolError: (error: unknown) => unknown;
    charge?: typeof chargeAgentToolCall;
  },
): Server => {
  const registrar = server as unknown as ToolRegistrar;
  const registerTool = registrar.registerTool.bind(registrar);
  registrar.registerTool = (name, config, handler) => registerTool(name, config, (...args: unknown[]) => (
    agentToolCalls.run({ toolName: name, tier: null, memo: new Map() }, async () => {
      try {
        const subject = await resolveSubject();
        const context = agentToolCalls.getStore();
        if (context) context.tier = subject.tier;
        await charge({ toolName: name, subject });
      } catch (error) {
        return toolError(error);
      }
      return handler(...args);
    })
  ));
  return server;
};
