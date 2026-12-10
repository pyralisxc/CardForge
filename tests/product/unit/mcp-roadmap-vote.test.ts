import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const f = vi.hoisted(() => ({ vote: vi.fn(), rate: vi.fn() }));
vi.mock('@/features/roadmap/server', async (original) => ({ ...await original<object>(), voteRoadmapItem: f.vote }));
vi.mock('@/infrastructure/security/abuseProtection', async (original) => ({ ...await original<object>(), consumeRateLimit: f.rate }));
import { voteRoadmapItemAsAccount } from '@/features/studio-documents/server/mcpRoadmapTools';

const item = { id: 'item-1', title: 'Dark mode', status: 'planned', upVotes: 3, downVotes: 1, userVote: 'up' };
beforeEach(() => {
  vi.resetAllMocks();
  f.rate.mockResolvedValue({ allowed: true });
  f.vote.mockResolvedValue({ items: [item] });
});

it('votes as the derived account with the website rate limit and returns a compact receipt', async () => {
  const result = await voteRoadmapItemAsAccount('user-1', { itemId: 'item-1', vote: 'up' });
  expect(f.rate).toHaveBeenCalledWith({ action: 'roadmap-vote', identity: 'user-1', limit: 120, windowSeconds: 3600 });
  expect(f.vote).toHaveBeenCalledWith({ userId: 'user-1', itemId: 'item-1', vote: 'up' });
  expect(result).toMatchObject({ itemId: 'item-1', vote: 'up', upVotes: 3, downVotes: 1, title: 'Dark mode', warning: null });
});

it('withdraw maps to null and repeating is the same store call (idempotent set)', async () => {
  f.vote.mockResolvedValue({ items: [{ ...item, userVote: null }] });
  expect((await voteRoadmapItemAsAccount('user-1', { itemId: 'item-1', vote: 'withdraw' })).vote).toBeNull();
  expect(f.vote).toHaveBeenCalledWith({ userId: 'user-1', itemId: 'item-1', vote: null });
});

it('rejects forged authority and bad votes before any write; rate limit blocks the store', async () => {
  for (const bad of [{ itemId: 'a', vote: 'sideways' }, { itemId: 'a', vote: 'up', userId: 'other' }, { vote: 'up' }]) {
    await expect(voteRoadmapItemAsAccount('user-1', bad)).rejects.toMatchObject({ status: 400 });
  }
  f.rate.mockResolvedValue({ allowed: false, retryAfterSeconds: 9 });
  await expect(voteRoadmapItemAsAccount('user-1', { itemId: 'a', vote: 'up' })).rejects.toMatchObject({ status: 429 });
  expect(f.vote).not.toHaveBeenCalled();
});
