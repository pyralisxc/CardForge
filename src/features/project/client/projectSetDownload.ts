import { CARDFORGE_PROJECT_FILE_EXTENSION, normalizeProjectFileName } from '../model/projectPackage';

import { buildBrowserCardForgeProjectSnapshot } from './browserProjectPackage';
import { saveCardForgeProjectPackageToDevice } from './projectPackageDeviceSave';
import { captureCardSetProjectDocument } from './projectWorkspaceDocument';

/**
 * Builds and downloads one Set as a portable .cardforge file. Download creates a
 * copy, not a file-system write grant. Throws rather than produce an incomplete file.
 */
export const downloadCardSetPackage = async (
  setId: string,
  { onStart }: { onStart?: (cardCount: number) => void } = {},
): Promise<{ projectName: string; fileName: string; cardCount: number }> => {
  const document = await captureCardSetProjectDocument(setId);
  const availableTemplateIds = new Set(document.userTemplates.map((template) => template.id));
  const referencedTemplateIds = [
    ...(document.cardSets[0].templateIds ?? []),
    ...document.storedCards.flatMap((card) => [card.templateId, card.backingTemplateId]),
  ];
  if (referencedTemplateIds.some((id) => id && !availableTemplateIds.has(id))) {
    throw new Error('A Template used or prepared by this Set is unavailable. Restore it before downloading; your work remains unchanged.');
  }
  const projectName = normalizeProjectFileName(document.cardSets[0].name);
  const snapshot = await buildBrowserCardForgeProjectSnapshot({ document, name: projectName });
  onStart?.(document.storedCards.length);
  await saveCardForgeProjectPackageToDevice({
    fileName: `${projectName}${CARDFORGE_PROJECT_FILE_EXTENSION}`,
    snapshot,
    // Download creates a portable copy, not a file-system write grant.
    pickerWindow: {},
  });
  return { projectName, fileName: `${projectName}${CARDFORGE_PROJECT_FILE_EXTENSION}`, cardCount: document.storedCards.length };
};
