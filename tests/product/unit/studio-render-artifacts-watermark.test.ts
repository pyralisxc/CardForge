import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  write: vi.fn(),
  render: vi.fn(),
  stamp: vi.fn(),
  sheet: vi.fn(),
  limit: vi.fn(),
}));
vi.mock('@/features/render-artifacts/server', async () => {
  const { requiresServerWatermark } = await import('@/features/render-artifacts/server/serverWatermark');
  return {
    applyServerWatermark: mocks.stamp,
    composeCanonicalContactSheet: mocks.sheet,
    createStudioRenderArtifactDescriptor: (input: Record<string, unknown>) => ({ ...input, sourceKind: 'studio-document', rendererVersion: 'test' }),
    readRenderArtifact: mocks.read,
    renderCanonicalBrowserImages: mocks.render,
    requiresServerWatermark,
    writeRenderArtifact: mocks.write,
  };
});
vi.mock('@/features/mcp-usage/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/mcp-usage/server')>()),
  recordMcpWorkflowObservation: vi.fn(),
}));
vi.mock('@/infrastructure/security/abuseProtection', () => ({ consumeRateLimit: mocks.limit }));
vi.mock('@/features/studio-documents/server/studioDocumentPreviewToken', () => ({ createStudioDocumentPreviewToken: () => 'signed' }));

import {
  ensureSelectedCardArtifacts,
  ensureSetContactSheetArtifact,
  ensureTemplatePreviewArtifact,
} from '@/features/studio-documents/server/studioRenderArtifacts';
import type { StudioDocument } from '@/features/studio-documents/model';

const document = {
  id: 'doc',
  revision: 3,
  document: {
    userTemplates: [{ id: 'template' }],
    cardSets: [{ id: 'set', name: 'Set' }],
    storedCards: [{ uniqueId: 'card-1', setId: 'set' }, { uniqueId: 'card-2', setId: 'set' }],
  },
} as unknown as StudioDocument;
const base = { ownerUserId: 'user', document, publicOrigin: 'https://preview.example' };

describe('agent preview renders are watermarked on the server', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.read.mockResolvedValue(null);
    mocks.limit.mockResolvedValue({ allowed: true });
    mocks.stamp.mockImplementation(async (bytes: Buffer) => Buffer.concat([bytes, Buffer.from('+mark')]));
    mocks.sheet.mockResolvedValue(Buffer.from('sheet'));
    mocks.write.mockImplementation(async ({ descriptor, bytes }) => ({ ...descriptor, bytes, artifactId: descriptor.subjectId, mimeType: 'image/png', byteLength: bytes.length, cacheHit: false }));
    mocks.render.mockImplementation(async ({ expectedCount, selector }: { expectedCount: number; selector: string }) => (
      selector.includes('template')
        ? [{ subjectId: 'template', bytes: Buffer.from('clean') }]
        : ['card-1', 'card-2'].slice(0, expectedCount).map((subjectId) => ({ subjectId, bytes: Buffer.from('clean') }))
    ));
  });

  it.each([
    ['missing entitlement', undefined],
    ['Free entitlement', false],
  ])('stamps the Template preview for %s and caches it under a watermarked identity', async (_label, canExportClean) => {
    const artifact = await ensureTemplatePreviewArtifact({ ...base, canExportClean });
    expect(mocks.stamp).toHaveBeenCalledTimes(1);
    expect(artifact.bytes.toString()).toBe('clean+mark');
    expect(mocks.read.mock.calls[0][0].descriptor.profile).toBe('virtual-150-watermarked-v1');
    expect(mocks.write.mock.calls[0][0].descriptor.profile).toBe('virtual-150-watermarked-v1');
  });

  it('delivers clean Template pixels only to a clean entitlement, under the clean identity', async () => {
    const artifact = await ensureTemplatePreviewArtifact({ ...base, canExportClean: true });
    expect(mocks.stamp).not.toHaveBeenCalled();
    expect(artifact.bytes.toString()).toBe('clean');
    expect(mocks.read.mock.calls[0][0].descriptor.profile).toBe('virtual-150');
  });

  it('stamps every selected card for Free accounts', async () => {
    const result = await ensureSelectedCardArtifacts({ ...base, setId: 'set', cardIds: ['card-1', 'card-2'], canExportClean: false });
    expect(mocks.stamp).toHaveBeenCalledTimes(2);
    expect(result.artifacts.map((artifact) => artifact.bytes.toString())).toEqual(['clean+mark', 'clean+mark']);
    expect(mocks.write.mock.calls.every(([call]) => call.descriptor.profile === 'virtual-150-watermarked-v1')).toBe(true);
  });

  it('builds a Free contact sheet only from stamped cards under a watermarked identity', async () => {
    const result = await ensureSetContactSheetArtifact({ ...base, setId: 'set', canExportClean: false });
    expect(mocks.sheet).toHaveBeenCalledWith([Buffer.from('clean+mark'), Buffer.from('clean+mark')]);
    expect(result.artifact?.profile).toBe('virtual-150-contact-sheet-3col-watermarked-v1');
  });

  it('keeps the entitled contact sheet clean', async () => {
    const result = await ensureSetContactSheetArtifact({ ...base, setId: 'set', canExportClean: true });
    expect(mocks.stamp).not.toHaveBeenCalled();
    expect(result.artifact?.profile).toBe('virtual-150-contact-sheet-3col');
  });

  it('does not cache or deliver anything when stamping fails', async () => {
    mocks.stamp.mockRejectedValue(new Error('stamp failed'));
    await expect(ensureTemplatePreviewArtifact({ ...base, canExportClean: false })).rejects.toThrow('stamp failed');
    expect(mocks.write).not.toHaveBeenCalled();
  });
});
