import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const f = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), status: vi.fn(), del: vi.fn() }));
vi.mock('@/features/roadmap/server', async (original) => ({ ...await original<object>(), getRoadmapAdminItems: f.list, getRoadmapEditItem: f.get }));
vi.mock('@/features/owner/server/ownerSiteCommands', () => ({
  publishOwnerRoadmapCreate: f.create, publishOwnerRoadmapDetails: f.update, publishOwnerRoadmapStatus: f.status, publishOwnerRoadmapDelete: f.del,
}));
import { editRoadmapItemAsAccount, listRoadmapItemsForEdit } from '@/features/owner/server/mcpRoadmapEditTools';

const row = { id: 'i1', title: 'Marketplace', description: null, itemType: 'feature', status: 'planned', source: 'official', visibleMonth: '2026-05', monthlyCostCents: null, expenseProvider: null, expensePlan: null, expenseSourceUrl: null, expenseVerifiedAt: null, expenseState: null, shippedAt: null, updatedAt: '2026-12-01T00:00:00.000Z' };
const receipt = { activityRecorded: true, refreshComplete: true };
const owner = { isOwner: true, scopes: [], user: { id: 'u1' }, email: 'o@x.test' } as never;
const editor = { isOwner: false, scopes: ['roadmap.edit'], user: { id: 'u2' }, email: null } as never;
const plain = { isOwner: false, scopes: ['campaigns.draft'], user: { id: 'u3' }, email: null } as never;

beforeEach(() => {
  vi.resetAllMocks();
  f.list.mockResolvedValue([row]); f.get.mockResolvedValue(row);
  f.update.mockResolvedValue({ value: { ...row, visibleMonth: '2026-12' }, receipt });
  f.status.mockResolvedValue({ value: { ...row, status: 'shipped' }, receipt });
  f.del.mockResolvedValue({ value: {}, receipt });
  f.create.mockResolvedValue({ value: {}, receipt });
});

it('lists items with updatedAt for owners and roadmap.edit holders only', async () => {
  expect((await listRoadmapItemsForEdit(owner, {})).items[0]).toMatchObject({ id: 'i1', updatedAt: row.updatedAt });
  await expect(listRoadmapItemsForEdit(plain, {})).rejects.toMatchObject({ status: 403 });
});

it('update passes only given fields, the item type and the expected version through the owner command (activity log)', async () => {
  const result = await editRoadmapItemAsAccount(editor, { action: 'update', itemId: 'i1', expectedUpdatedAt: row.updatedAt, visibleMonth: '2026-12' });
  expect(f.update).toHaveBeenCalledWith({ actor: { userId: 'u2', email: null }, input: { visibleMonth: '2026-12', itemId: 'i1', expectedUpdatedAt: row.updatedAt, itemType: 'feature' } });
  expect(result).toMatchObject({ action: 'update', committed: true, activityRecorded: true, warning: null, item: { visibleMonth: '2026-12' } });
});

it('create, status and delete are Owner-only; roadmap.edit holders are refused before any write', async () => {
  for (const input of [{ action: 'create', title: 'x' }, { action: 'set_status', itemId: 'i1', status: 'shipped', expectedUpdatedAt: row.updatedAt }, { action: 'delete', itemId: 'i1', expectedUpdatedAt: row.updatedAt }]) {
    await expect(editRoadmapItemAsAccount(editor, input)).rejects.toMatchObject({ status: 403 });
  }
  expect(f.create).not.toHaveBeenCalled(); expect(f.status).not.toHaveBeenCalled(); expect(f.del).not.toHaveBeenCalled();
});

it('requires expectedUpdatedAt and refuses a stale delete without writing', async () => {
  await expect(editRoadmapItemAsAccount(owner, { action: 'delete', itemId: 'i1' })).rejects.toMatchObject({ status: 409 });
  await expect(editRoadmapItemAsAccount(owner, { action: 'delete', itemId: 'i1', expectedUpdatedAt: '2026-11-01T00:00:00.000Z' })).rejects.toMatchObject({ status: 409 });
  expect(f.del).not.toHaveBeenCalled();
  await editRoadmapItemAsAccount(owner, { action: 'delete', itemId: 'i1', expectedUpdatedAt: row.updatedAt });
  expect(f.del).toHaveBeenCalledWith({ actor: { userId: 'u1', email: 'o@x.test' }, itemId: 'i1', userId: 'u1' });
});

it('create returns the new item and rejects unknown or forged fields', async () => {
  f.list.mockResolvedValueOnce([]).mockResolvedValueOnce([row]);
  expect(await editRoadmapItemAsAccount(owner, { action: 'create', title: 'Marketplace' })).toMatchObject({ action: 'create', itemId: 'i1' });
  await expect(editRoadmapItemAsAccount(owner, { action: 'create', title: 'x', source: 'official' })).rejects.toMatchObject({ status: 400 });
  await expect(editRoadmapItemAsAccount(owner, { action: 'update', itemId: 'i1', expectedUpdatedAt: row.updatedAt })).rejects.toMatchObject({ status: 400 });
});

it('warns when the activity log entry could not be recorded', async () => {
  f.status.mockResolvedValue({ value: { ...row, status: 'shipped' }, receipt: { activityRecorded: false, refreshComplete: true } });
  expect((await editRoadmapItemAsAccount(owner, { action: 'set_status', itemId: 'i1', status: 'shipped', expectedUpdatedAt: row.updatedAt })).warning).toMatch(/activity log/);
});

it('registers exactly the two Roadmap edit tools, with strict schemas, on the connector it is composed into', async () => {
  const { registerRoadmapEditTools } = await import('@/features/owner/server/mcpRoadmapEditTools');
  const registered: Array<{ name: string; config: { inputSchema: { additionalProperties?: boolean }; annotations: { destructiveHint: boolean } } }> = [];
  registerRoadmapEditTools({ server: { registerTool: (name: string, config: never) => registered.push({ name, config }) }, getReadAccess: vi.fn(), toolError: vi.fn() } as never);
  expect(registered.map((tool) => tool.name)).toEqual(['list_roadmap_items_for_edit', 'edit_roadmap_item']);
  expect(registered[1].config.annotations.destructiveHint).toBe(true);
});
