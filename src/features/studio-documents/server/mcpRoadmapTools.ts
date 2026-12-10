import { fromJsonSchema, type JsonSchemaType } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { observeMcpToolExecution } from '@/features/mcp-usage/server';
import { RoadmapStoreError, voteRoadmapItem } from '@/features/roadmap/server';
import { consumeRateLimit, RateLimitExceededError } from '@/infrastructure/security/abuseProtection';
import type { registerPipelineTools } from './mcpPipelineTools';

export const roadmapVoteInput = z.object({
  itemId: z.string().min(1).max(100),
  vote: z.enum(['up', 'down', 'withdraw']),
}).strict();

export const roadmapVoteResult = z.object({
  itemId: z.string(),
  vote: z.enum(['up', 'down']).nullable(),
  upVotes: z.number().int().nullable(),
  downVotes: z.number().int().nullable(),
  status: z.string().nullable(),
  title: z.string().nullable(),
  warning: z.string().nullable(),
}).strict();

/** Same rules as the website vote (POST /api/roadmap/votes): signed-in account, 120 votes/hour, one vote per item. */
export async function voteRoadmapItemAsAccount(userId: string, input: unknown) {
  const parsed = roadmapVoteInput.safeParse(input);
  if (!parsed.success) throw new RoadmapStoreError('Provide a roadmap itemId and a vote of up, down or withdraw.', 400);
  const limit = await consumeRateLimit({ action: 'roadmap-vote', identity: userId, limit: 120, windowSeconds: 3600 });
  if (!limit.allowed) throw new RateLimitExceededError('Too many roadmap votes.', limit.retryAfterSeconds, { resource: 'roadmap_votes', maximum: 120, unit: 'attempts_per_hour' });
  const { itemId, vote } = parsed.data;
  const payload = await voteRoadmapItem({ userId, itemId, vote: vote === 'withdraw' ? null : vote });
  const item = payload.items.find((candidate) => candidate.id === itemId);
  return roadmapVoteResult.parse({
    itemId,
    vote: item?.userVote ?? (vote === 'withdraw' ? null : vote),
    upVotes: item?.upVotes ?? null,
    downVotes: item?.downVotes ?? null,
    status: item?.status ?? null,
    title: item?.title ?? null,
    warning: payload.mutationWarning ?? (item ? null : 'Vote saved; the item is no longer on the visible board.'),
  });
}

export function registerRoadmapTools({ server, getReadAccess, toolError }: Parameters<typeof registerPipelineTools>[0]) {
  server.registerTool('vote_roadmap_item', {
    description: 'Set, change or withdraw YOUR vote on one public Roadmap item (up, down or withdraw), as the signed-in account. Same rules and 120/hour limit as the website vote: one vote per item, setting the same vote again is a no-op, withdraw removes it. Archived items refuse new votes. Only when the user asks; confirm the exact item. Find ids with the public GET /api/roadmap board.',
    inputSchema: fromJsonSchema<Record<string, unknown>>(z.toJSONSchema(roadmapVoteInput, { io: 'input' }) as JsonSchemaType),
    outputSchema: fromJsonSchema<Record<string, unknown>>(z.toJSONSchema(roadmapVoteResult) as JsonSchemaType),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (input) => {
    try {
      const access = await getReadAccess();
      return await observeMcpToolExecution({
        ownerUserId: access.user.id, toolName: 'vote_roadmap_item', input,
        execute: async () => {
          const result = await voteRoadmapItemAsAccount(access.user.id, input);
          return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result };
        },
      });
    } catch (error) { return toolError(error); }
  });
}
