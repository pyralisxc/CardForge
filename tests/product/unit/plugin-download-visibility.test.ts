import { describe, expect, it, vi } from 'vitest';
import { mayShowOwnerDownloads, mayShowContributorDownloads } from '@/features/plugin-distribution/lib/ownerDownloadVisibility';

describe('server-rendered Owner download visibility (display only)', () => {
  it('is hidden for anonymous and non-Owner accounts', async () => {
    expect(await mayShowOwnerDownloads(async () => ({user:null,ownerAccess:{isOwner:false}}))).toBe(false);
    expect(await mayShowOwnerDownloads(async () => ({user:{id:'member'},ownerAccess:{isOwner:false}}))).toBe(false);
  });
  it('appears only with a signed-in authenticated Owner result', async () => {
    expect(await mayShowOwnerDownloads(async () => ({user:{id:'owner'},ownerAccess:{isOwner:true}}))).toBe(true);
    expect(await mayShowOwnerDownloads(async () => ({user:null,ownerAccess:{isOwner:true}}))).toBe(false);
  });
  it('fails closed on identity rejection without requiring Studio to be hidden', async () => {
    const read = vi.fn().mockRejectedValue(new Error('identity unavailable'));
    expect(await mayShowOwnerDownloads(read)).toBe(false);
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('server-rendered Contributor download visibility (display only)', () => {
  it('is hidden for anonymous (401) and non-contributor (403) visitors', async () => {
    expect(await mayShowContributorDownloads(async () => 401)).toBe(false);
    expect(await mayShowContributorDownloads(async () => 403)).toBe(false);
  });
  it('appears for an Owner or active Contributor (200)', async () => {
    expect(await mayShowContributorDownloads(async () => 200)).toBe(true);
  });
  it('fails closed when the access check throws', async () => {
    expect(await mayShowContributorDownloads(async () => { throw new Error('unavailable'); })).toBe(false);
  });
});
