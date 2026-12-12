import type { CardSet, StoredDisplayCard } from '@/domain/cards';
import {
  AGENT_GLOBAL_CONCURRENT_RENDERS,
  currentAgentRateTier,
  getAgentRateLimits,
  recordMcpWorkflowObservation,
} from '@/features/mcp-usage/server';
import {
  applyServerWatermark,
  composeCanonicalContactSheet,
  createStudioRenderArtifactDescriptor,
  readRenderArtifact,
  renderCanonicalBrowserImages,
  requiresServerWatermark,
  type RenderArtifact,
  writeRenderArtifact,
} from '@/features/render-artifacts/server';
import type { StudioDocument } from '@/features/studio-documents/model';
import { consumeRateLimit } from '@/infrastructure/security/abuseProtection';

import { StudioDocumentStoreError } from './StudioDocumentStoreError';
import { createStudioDocumentPreviewToken } from './studioDocumentPreviewToken';

export const MAX_CANONICAL_SET_PREVIEW_CARDS = 12;
const PREVIEW_PROFILE = 'virtual-150';
const CONTACT_SHEET_PROFILE = 'virtual-150-contact-sheet-3col';
const WATERMARKED_PROFILE_SUFFIX = '-watermarked-v1';

/**
 * The canonical preview page renders clean pixels; the server stamps the
 * watermark before anything is cached or delivered. Watermarked and clean
 * pixels never share a cache identity, so a Free account cannot receive a
 * clean artifact cached while it was entitled (or the reverse).
 */
const renderProfile = (base: string, watermarked: boolean) => (
  watermarked ? `${base}${WATERMARKED_PROFILE_SUFFIX}` : base
);

const finishRenderedBytes = (bytes: Buffer, watermarked: boolean) => (
  watermarked ? applyServerWatermark(bytes) : Promise.resolve(bytes)
);

const recordRenderObservation = async ({
  ownerUserId,
  document,
  renderCacheChecks = 0,
  cacheHits = 0,
  canonicalRenders = 0,
  renderOperations = 0,
  renderLatencyMs = 0,
}: {
  ownerUserId: string;
  document: StudioDocument;
  renderCacheChecks?: number;
  cacheHits?: number;
  canonicalRenders?: number;
  renderOperations?: number;
  renderLatencyMs?: number;
}) => {
  try {
    await recordMcpWorkflowObservation({
      ownerUserId,
      documentId: document.id,
      renderCacheChecks,
      cacheHits,
      canonicalRenders,
      renderOperations,
      renderLatencyMs,
      createIfMissing: true,
    });
  } catch (error) {
    console.error('MCP render workflow recorder failed open:', error);
  }
};

// Outside an agent tool call (no resolved plan) the Free limits apply.
const currentRenderLimits = () => getAgentRateLimits(currentAgentRateTier() ?? 'free');

const renderCapacity = (ownerUserId: string) => ({
  ownerUserId,
  perOwnerLimit: currentRenderLimits().concurrentRenders,
  globalLimit: AGENT_GLOBAL_CONCURRENT_RENDERS,
});

const consumeUncachedRenderBudget = async (ownerUserId: string) => {
  const result = await consumeRateLimit({
    action: 'studio-ai-render',
    identity: ownerUserId,
    limit: currentRenderLimits().uncachedRendersPerHour,
    windowSeconds: 3600,
  });
  if (!result.allowed) {
    throw new StudioDocumentStoreError(
      'Too many uncached CardForge renders were requested. Reuse the current revision or try again later.',
      429,
    );
  }
};

const previewToken = (document: StudioDocument, ownerUserId: string) => createStudioDocumentPreviewToken({
  documentId: document.id,
  ownerUserId,
  revision: document.revision,
});

export const ensureTemplatePreviewArtifact = async ({
  ownerUserId,
  document,
  publicOrigin,
  canExportClean,
}: {
  ownerUserId: string;
  document: StudioDocument;
  publicOrigin: string;
  /** Server-resolved clean-export entitlement. Anything but `true` watermarks. */
  canExportClean?: boolean;
}): Promise<RenderArtifact> => {
  const watermarked = requiresServerWatermark(canExportClean);
  const template = document.document.userTemplates[0];
  if (!template?.id) throw new StudioDocumentStoreError('This working document does not contain a renderable Template.', 409);
  const descriptor = createStudioRenderArtifactDescriptor({
    sourceId: document.id,
    sourceRevision: document.revision,
    kind: 'template-preview',
    subjectId: template.id,
    face: 'front',
    profile: renderProfile(PREVIEW_PROFILE, watermarked),
  });
  const cached = await readRenderArtifact({ ownerUserId, descriptor });
  await recordRenderObservation({
    ownerUserId,
    document,
    renderCacheChecks: 1,
    cacheHits: cached ? 1 : 0,
  });
  if (cached) return cached;
  await consumeUncachedRenderBudget(ownerUserId);
  const token = previewToken(document, ownerUserId);
  const renderStartedAt = Date.now();
  const images = await renderCanonicalBrowserImages({
    publicOrigin,
    renderUrl: `${publicOrigin}/mcp-template-preview?token=${encodeURIComponent(token)}&revision=${document.revision}`,
    selector: 'img[data-cardforge-render-artifact="template-preview"]',
    expectedCount: 1,
    capacity: renderCapacity(ownerUserId),
  });
  await recordRenderObservation({
    ownerUserId,
    document,
    canonicalRenders: images.length,
    renderOperations: 1,
    renderLatencyMs: Math.max(0, Date.now() - renderStartedAt),
  });
  const rendered = images[0];
  if (!rendered) throw new StudioDocumentStoreError('CardForge did not produce the canonical Template preview.', 500);
  return writeRenderArtifact({ ownerUserId, descriptor, bytes: await finishRenderedBytes(rendered.bytes, watermarked) });
};

const getSet = (document: StudioDocument, setId: string): CardSet => {
  const set = document.document.cardSets.find((candidate) => candidate.id === setId);
  if (!set) throw new StudioDocumentStoreError('That Set is not part of this working document.', 404);
  return set;
};

const ensureCardArtifacts = async ({
  ownerUserId,
  document,
  set,
  cards,
  publicOrigin,
  watermarked,
}: {
  ownerUserId: string;
  document: StudioDocument;
  set: CardSet;
  cards: StoredDisplayCard[];
  publicOrigin: string;
  watermarked: boolean;
}): Promise<RenderArtifact[]> => {
  const descriptors = cards.map((card) => createStudioRenderArtifactDescriptor({
    sourceId: document.id,
    sourceRevision: document.revision,
    kind: 'card-preview',
    subjectId: card.uniqueId,
    face: 'front',
    profile: renderProfile(PREVIEW_PROFILE, watermarked),
  }));
  const artifacts = await Promise.all(descriptors.map((descriptor) => readRenderArtifact({ ownerUserId, descriptor })));
  await recordRenderObservation({
    ownerUserId,
    document,
    renderCacheChecks: descriptors.length,
    cacheHits: artifacts.filter((artifact) => artifact !== null).length,
  });
  const missingIndexes = artifacts.flatMap((artifact, index) => artifact === null ? [index] : []);
  if (missingIndexes.length > 0) {
    await consumeUncachedRenderBudget(ownerUserId);
    const token = previewToken(document, ownerUserId);
    const missingCards = missingIndexes.map((index) => cards[index]!);
    const cardIds = missingCards.map((card) => card.uniqueId).join(',');
    const renderStartedAt = Date.now();
    const renderedImages = await renderCanonicalBrowserImages({
      publicOrigin,
      renderUrl: `${publicOrigin}/mcp-card-set-preview?token=${encodeURIComponent(token)}&setId=${encodeURIComponent(set.id)}&cardIds=${encodeURIComponent(cardIds)}&revision=${document.revision}`,
      selector: 'img[data-cardforge-render-artifact="card-preview"]',
      expectedCount: missingCards.length,
      capacity: renderCapacity(ownerUserId),
    });
    await recordRenderObservation({
      ownerUserId,
      document,
      canonicalRenders: renderedImages.length,
      renderOperations: 1,
      renderLatencyMs: Math.max(0, Date.now() - renderStartedAt),
    });
    const renderedById = new Map(renderedImages.map((image) => [image.subjectId, image.bytes]));
    for (const index of missingIndexes) {
      const card = cards[index]!;
      const bytes = renderedById.get(card.uniqueId);
      if (!bytes) throw new StudioDocumentStoreError(`CardForge did not produce the canonical render for card ${card.uniqueId}.`, 500);
      artifacts[index] = await writeRenderArtifact({
        ownerUserId,
        descriptor: descriptors[index]!,
        bytes: await finishRenderedBytes(bytes, watermarked),
      });
    }
  }
  const complete = artifacts.filter((artifact): artifact is RenderArtifact => artifact !== null);
  if (complete.length !== cards.length) throw new StudioDocumentStoreError('CardForge could not complete the requested canonical card renders.', 500);
  return complete;
};

export const ensureSelectedCardArtifacts = async ({
  ownerUserId,
  document,
  setId,
  cardIds,
  publicOrigin,
  canExportClean,
}: {
  ownerUserId: string;
  document: StudioDocument;
  setId: string;
  cardIds: string[];
  publicOrigin: string;
  /** Server-resolved clean-export entitlement. Anything but `true` watermarks. */
  canExportClean?: boolean;
}): Promise<{ artifacts: RenderArtifact[]; cardIds: string[] }> => {
  const set = getSet(document, setId);
  const byId = new Map(document.document.storedCards.filter((card) => card.setId === set.id).map((card) => [card.uniqueId, card]));
  const cards = cardIds.map((cardId) => {
    const card = byId.get(cardId);
    if (!card) throw new StudioDocumentStoreError(`Card ${cardId} is not part of Set ${set.id}. Reload the Set once and retry with stable card ids.`, 404);
    return card;
  });
  return {
    artifacts: await ensureCardArtifacts({
      ownerUserId,
      document,
      set,
      cards,
      publicOrigin,
      watermarked: requiresServerWatermark(canExportClean),
    }),
    cardIds: cards.map((card) => card.uniqueId),
  };
};

export const ensureSetContactSheetArtifact = async ({
  ownerUserId,
  document,
  setId,
  publicOrigin,
  canExportClean,
}: {
  ownerUserId: string;
  document: StudioDocument;
  setId: string;
  publicOrigin: string;
  /** Server-resolved clean-export entitlement. Anything but `true` watermarks. */
  canExportClean?: boolean;
}): Promise<{ artifact: RenderArtifact | null; previewSampleCount: number }> => {
  const watermarked = requiresServerWatermark(canExportClean);
  const set = getSet(document, setId);
  const cards = document.document.storedCards.filter((card) => card.setId === set.id).slice(0, MAX_CANONICAL_SET_PREVIEW_CARDS);
  if (cards.length === 0) return { artifact: null, previewSampleCount: 0 };
  const contactDescriptor = createStudioRenderArtifactDescriptor({
    sourceId: document.id,
    sourceRevision: document.revision,
    kind: 'set-contact-sheet',
    subjectId: set.id,
    face: 'front',
    profile: renderProfile(CONTACT_SHEET_PROFILE, watermarked),
  });
  const cachedContact = await readRenderArtifact({ ownerUserId, descriptor: contactDescriptor });
  await recordRenderObservation({
    ownerUserId,
    document,
    renderCacheChecks: 1,
    cacheHits: cachedContact ? 1 : 0,
  });
  if (cachedContact) return { artifact: cachedContact, previewSampleCount: cards.length };
  // Card artifacts are already stamped when watermarked, so every card in the sheet carries the mark.
  const cardArtifacts = await ensureCardArtifacts({ ownerUserId, document, set, cards, publicOrigin, watermarked });
  const contactBytes = await composeCanonicalContactSheet(cardArtifacts.map((artifact) => artifact.bytes));
  const artifact = await writeRenderArtifact({ ownerUserId, descriptor: contactDescriptor, bytes: contactBytes });
  return { artifact, previewSampleCount: cards.length };
};
