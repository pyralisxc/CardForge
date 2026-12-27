"use client";

import {
  decodeCardForgeProjectPackage,
  ProjectPackageError,
} from '../lib/projectPackageCodec';
import { materializeBrowserProjectSnapshot } from './browserProjectPackage';
import { applyProjectDocumentToWorkspace } from './projectWorkspaceDocument';
import type { ProjectDocumentV1 } from '../model/projectDocument';
import { materializeProjectTemplateOwnership, materializeSetPlanOwnership } from '../model/projectDocument';
import { getCardSetTemplateIds } from '../model/setTemplateOwnership';
import { useProjectStore } from '../store/workspaceStore';

export interface PublishedSetCopyResult {
  setId: string;
  setName: string;
  cardCount: number;
}

/**
 * A starter is exactly one Set. Older packages carry the published Template
 * twice: the Set's own Design and the shared original it was copied from.
 * Only the Set's Design belongs in the new Set; the original stays in Shared.
 */
const keepOnlySetTemplates = (document: ProjectDocumentV1): ProjectDocumentV1 => {
  const owned = materializeProjectTemplateOwnership(materializeSetPlanOwnership(document)).document;
  const used = new Set(owned.cardSets.flatMap((set) => getCardSetTemplateIds(owned, set.id)));
  return { ...owned, userTemplates: owned.userTemplates.filter((template) => Boolean(template.id && used.has(template.id))) };
};

export const createPublishedSetCopy = async ({
  packageUrl,
  expectedName,
}: {
  packageUrl: string;
  expectedName?: string;
}): Promise<PublishedSetCopyResult> => {
  const response = await fetch(packageUrl, { cache: 'no-store' });
  if (!response.ok) throw new ProjectPackageError('The published Set package is unavailable.');
  const snapshot = await decodeCardForgeProjectPackage(await response.blob());
  const document = await materializeBrowserProjectSnapshot(snapshot);
  if (document.cardSets.length !== 1) throw new ProjectPackageError('Published starters must contain exactly one Set.');
  const sourceSetId = document.cardSets[0]?.id;
  if (!sourceSetId || !document.storedCards.some((card) => card.setId === sourceSetId)) {
    throw new ProjectPackageError('Published starters must contain at least one card.');
  }
  await applyProjectDocumentToWorkspace(keepOnlySetTemplates(document), 'copy');
  const state = useProjectStore.getState();
  const set = state.activeCardSet;
  if (!set) throw new ProjectPackageError('The published Set could not be added to this Desk.');
  if (expectedName?.trim() && set.name !== expectedName.trim()) {
    state.renameCardSet(set.id, expectedName.trim());
  }
  const next = useProjectStore.getState();
  if (!next.activeCardSet) throw new ProjectPackageError('The published Set could not be focused on this Desk.');
  const activeSet = next.activeCardSet;
  return {
    setId: activeSet.id,
    setName: activeSet.name,
    cardCount: next.storedCards.filter((card) => card.setId === activeSet.id).length,
  };
};
