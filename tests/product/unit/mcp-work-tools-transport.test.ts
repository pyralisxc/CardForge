import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ get: vi.fn(), checkout: vi.fn(), commit: vi.fn(), item: vi.fn(), catalog: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/features/personal-library/server', async (o) => ({ ...await o<object>(), getPersonalLibraryItem: m.item }));
vi.mock('@/features/studio-documents/server/studioDocumentStore', async (o) => ({ ...await o<object>(), getStudioDocument: m.get }));
vi.mock('@/features/studio-documents/server/studioDocumentAccess', () => ({ getStudioDocumentRetentionHours: vi.fn(async () => 24) }));
vi.mock('@/features/studio-documents/server/studioCreationLibrary', async (o) => ({ ...await o<object>(), searchStudioCreationLibrary: m.catalog }));
vi.mock('@/features/studio-documents/server/mcpProjectSourceBridge', async (o) => ({ ...await o<object>(), checkoutConnectedProjectForAgent: m.checkout, commitAgentWorkingProjectToSource: m.commit }));
vi.mock('@/features/studio-documents/server/mcpStudioAccess', () => {
  const access = async () => ({ user: { id: 'owner' }, entitlement: { isSignedIn: true, accountUserId: 'owner' } });
  return { getMcpStudioAccess: access, getMcpStudioReadAccess: access };
});
vi.mock('@/features/mcp-usage/server', async (o) => ({ ...await o<object>(), observeMcpToolExecution: async ({ execute }: { execute: () => Promise<unknown> }) => execute() }));
import { cardForgeMcpHandler } from '@/features/studio-documents/server/mcpServer';

const call = async (name: string, args: object) => {
  const response = await cardForgeMcpHandler(new Request('https://cardforge.test/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  }));
  const body = await response.text();
  return JSON.parse(body.split('\n').find((line) => line.startsWith('data: '))!.slice(6));
};
const docId = '11111111-1111-4111-8111-111111111111';
const prov = 'head:' + 'a'.repeat(64);
const proj = 'b'.repeat(64);
const doc = { id: docId, title: 'Dragons', revision: 4, expiresAt: '2026-12-12T00:00:00Z', sourceProjectProvider: null, sourceProjectExternalId: null, sourceProviderRevision: null, sourceProjectRevision: null, sourceProjectName: null };

describe('open_work and save_work through the real MCP transport', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns an existing working copy and flags it as having no connected source', async () => {
    m.get.mockResolvedValue(doc);
    const r = await call('open_work', { id: `copy:${docId}` });
    expect(r.result.isError).not.toBe(true);
    expect(r.result.structuredContent).toMatchObject({ access: 'editable', workDocument: { documentId: docId, revision: 4 }, source: null });
  });

  it('checks out a Drive project and resolves card ids to their project', async () => {
    m.checkout.mockResolvedValue({
      source: { provider: 'google-drive', fileId: 'f1', name: 'Orcs.cardforge', providerRevision: prov, projectRevision: proj },
      workingDocument: { id: docId, revision: 1, title: 'Orcs', expiresAt: '2026-12-12T00:00:00Z' },
    });
    const r = await call('open_work', { id: 'card:drive:f1:c9' });
    expect(r.result.isError).not.toBe(true);
    expect(m.checkout).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'f1' }));
    expect(r.result.structuredContent).toMatchObject({ focus: { kind: 'card', id: 'c9' }, source: { projectId: 'f1', providerRevision: prov } });
  });

  it('opens catalog items read-only and rejects unknown ids', async () => {
    m.catalog.mockResolvedValue([{ id: 'inter', name: 'Inter', kind: 'font' }]);
    const r = await call('open_work', { id: 'catalog:font:inter' });
    expect(r.result.structuredContent).toMatchObject({ access: 'read_only', workDocument: null, item: { id: 'inter' } });
    const bad = await call('open_work', { id: 'nonsense' });
    expect(bad.result.isError).toBe(true);
  });

  it('saves a Drive-linked working copy with its recorded revisions and refuses a stale document revision', async () => {
    m.get.mockResolvedValue({ ...doc, sourceProjectProvider: 'google-drive', sourceProjectExternalId: 'f1', sourceProviderRevision: prov, sourceProjectRevision: proj, sourceProjectName: 'Orcs.cardforge' });
    m.commit.mockResolvedValue({ status: 'committed', linkageFailure: null, documentId: docId, documentRevision: 4, previousProviderRevision: prov, previousProjectRevision: proj, source: { provider: 'google-drive', fileId: 'f1', name: 'Orcs.cardforge', providerRevision: 'head:' + 'c'.repeat(64), projectRevision: 'd'.repeat(64) } });
    const stale = await call('save_work', { documentId: docId, expectedDocumentRevision: 3 });
    expect(stale.result.isError).toBe(true);
    expect(m.commit).not.toHaveBeenCalled();
    const ok = await call('save_work', { documentId: docId, expectedDocumentRevision: 4 });
    expect(ok.result.isError).not.toBe(true);
    expect(m.commit).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'f1', expectedProviderRevision: prov, expectedProjectRevision: proj }));
    expect(ok.result.structuredContent).toMatchObject({ status: 'committed', source: { providerRevision: 'head:' + 'c'.repeat(64) } });
  });

  it('says plainly when a working copy has no connected source', async () => {
    m.get.mockResolvedValue(doc);
    const r = await call('save_work', { documentId: docId, expectedDocumentRevision: 4 });
    expect(r.result.structuredContent.status).toBe('no_connected_source');
    expect(m.commit).not.toHaveBeenCalled();
  });
});
