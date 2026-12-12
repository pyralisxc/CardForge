import { beforeEach, describe, expect, it, vi } from 'vitest';

const provider = vi.hoisted(() => ({ list: vi.fn(), docs: vi.fn(), assets: vi.fn(), catalog: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/features/project/server', async (importOriginal) => ({ ...await importOriginal<object>(), listGoogleDriveProjects: provider.list }));
vi.mock('@/features/personal-library/server/personalLibraryStore', async (importOriginal) => ({ ...await importOriginal<object>(), listPersonalLibraryItems: provider.assets }));
vi.mock('@/features/studio-documents/server/studioDocumentStore', async (importOriginal) => ({ ...await importOriginal<object>(), listStudioDocuments: provider.docs }));
vi.mock('@/features/studio-documents/server/studioDocumentAccess', () => ({ getStudioDocumentRetentionHours: vi.fn(async () => 24) }));
vi.mock('@/features/studio-documents/server/studioCreationLibrary', async (importOriginal) => ({ ...await importOriginal<object>(), searchStudioCreationLibrary: provider.catalog }));
vi.mock('@/features/studio-documents/server/mcpStudioAccess', () => {
  const access = async () => ({ user: { id: 'owner' }, entitlement: { isSignedIn: true, accountUserId: 'owner' } });
  return { getMcpStudioAccess: access, getMcpStudioReadAccess: access };
});
vi.mock('@/features/mcp-usage/server', async (o) => ({ ...await o<object>(), observeMcpToolExecution: async ({ execute }: { execute: () => Promise<unknown> }) => execute() }));
import { cardForgeMcpHandler } from '@/features/studio-documents/server/mcpServer';

const call = async (args: object) => {
  const response = await cardForgeMcpHandler(new Request('https://cardforge.test/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'find_in_library', arguments: args } }),
  }));
  const body = await response.text();
  return JSON.parse(body.split('\n').find((line) => line.startsWith('data: '))!.slice(6));
};

describe('find_in_library through the real MCP transport', () => {
  beforeEach(() => {
    provider.docs.mockResolvedValue([{ id: 'd1', title: 'Dragon Set', revision: 2, updatedAt: '2026-12-10T00:00:00Z', expiresAt: '2026-12-11T00:00:00Z' }]);
    provider.list.mockResolvedValue({ connection: { connected: false, configured: true }, projects: [] });
    provider.assets.mockResolvedValue({ items: [], count: 0, limit: 2000 });
    provider.catalog.mockResolvedValue([{ id: 'tpl', name: 'Dragon Frame', kind: 'template' }]);
  });

  it('merges sources, reports a disconnected Drive, and passes output validation', async () => {
    const result = await call({ query: 'dragon' });
    expect(result.error).toBeUndefined();
    expect(result.result.isError).not.toBe(true);
    const content = result.result.structuredContent;
    expect(content.total).toBe(2);
    expect(content.items.map((item: { id: string }) => item.id).sort()).toEqual(['catalog:template:tpl', 'copy:d1']);
    expect(content.items.find((item: { id: string }) => item.id === 'copy:d1').openWith).toEqual({ tool: 'open_work', id: 'copy:d1' });
    expect(content.sources.find((s: { source: string }) => s.source === 'drive').status).toBe('not_connected');
    expect(content.visibilityNote).toContain('browser');
  });

  it('marks a failing source unavailable rather than empty', async () => {
    provider.docs.mockRejectedValue(new Error('db down'));
    const result = await call({ source: 'account' });
    expect(result.result.isError).not.toBe(true);
    expect(result.result.structuredContent.sources[0]).toMatchObject({ source: 'account', status: 'unavailable', count: 0 });
  });
});
