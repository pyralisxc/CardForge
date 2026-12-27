import type {
  ActionAutomation,
  ActionAvailability,
  ActionDescriptor,
  ActionPermission,
  ActionSource,
  ActionSourceContext,
  FeatureOwnerId,
} from '@/features/app-shell/client/environment';
import { createSendToPipelineActionDescriptor } from '@/features/pipeline/client';

import {
  getAccountLibraryAvailableActions,
  type AccountLibraryItem,
  type AccountLibrarySource,
} from './accountLibrary';

/**
 * The one list of actions for a piece of work, shared by the Desk and the Library.
 * Each place renders this list and runs it through its own runtime. Place-only
 * tools (the Desk camera, Library Pipeline submission and Owner tools) stay with
 * their place and are not added here.
 */
export type SetActionPlace = 'desk' | 'library';

export interface SetActionOptions {
  /** Where the list is shown. Only labels and open results that differ per place depend on it. */
  place?: SetActionPlace;
  /** Disables every action, for example while another Library action is running. */
  disabledReason?: string;
  canUseProjectFiles?: boolean;
  /** The viewer can submit work to the Pipeline. */
  canContribute?: boolean;
  manageLocationResult?: 'navigation' | 'tool-opened';
}

const sourceMap: Record<AccountLibrarySource, ActionSource> = {
  device: 'browser-local',
  'google-drive': 'google-drive',
  'local-folder': 'local-folder',
  'assistant-draft': 'temporary',
  campaign: 'provider-native',
  pipeline: 'provider-native',
};

const human = (owner: 'cardforge' | 'provider' = 'cardforge'): ActionAutomation => ({
  kind: 'human-only',
  owner,
});

const openAutomation = (item: AccountLibraryItem): ActionAutomation => (
  !item.references.localSetId && item.references.driveFileId
    ? { kind: 'published-mcp', tools: ['find_in_library', 'open_work'] }
    : human()
);

const openOwner = (item: AccountLibraryItem): FeatureOwnerId => {
  const { references } = item;
  if (references.localSetId || references.localFolderWorkId) return 'project';
  if (references.campaignId) return 'marketing-content';
  if (references.pipelineLineageId) return 'pipeline';
  if (item.kind === 'working-draft') return 'studio-documents';
  return item.kind === 'template' ? 'template-editor' : 'card-generator';
};

const openPermission = (item: AccountLibraryItem): ActionPermission => (
  item.references.localSetId || item.references.localTemplateId || item.references.localFolderWorkId ? 'guest' : 'member'
);

const openLabel = (item: AccountLibraryItem, place: SetActionPlace): string => {
  const { references } = item;
  if (references.localSetId) return place === 'desk' ? 'Open Set' : 'Open on Desk';
  if (references.localFolderWorkId) return 'Open saved Set';
  if (references.localTemplateId) return 'Open in Studio';
  if (references.campaignId) return 'Open campaign workspace';
  if (references.pipelineLineageId) return 'Open published work';
  return place === 'desk' ? 'Open in Studio' : 'Open project';
};

export const getAccountLibraryActionSources = (item: AccountLibraryItem): ActionSourceContext[] => (
  item.locations.map((location, index) => ({
    id: `${item.id}:${location.source}:${index}`,
    label: location.label,
    source: sourceMap[location.source],
    currentRevisionAvailable: location.source === 'device' || item.revision !== null,
  }))
);

type ActionFields = Pick<ActionDescriptor, 'id' | 'label' | 'ownerFeature' | 'hierarchy' | 'result'> & Partial<ActionDescriptor>;

export const getAccountLibraryEnvironmentActions = (
  item: AccountLibraryItem,
  options: SetActionOptions = {},
): ActionDescriptor[] => {
  const { disabledReason, canUseProjectFiles = true, canContribute = false, place = 'library' } = options;
  const { references } = item;
  const availableActions = getAccountLibraryAvailableActions(item);
  const sources = getAccountLibraryActionSources(item).map((source) => source.source);
  const localSetId = references.localSetId;
  const availability: ActionAvailability = disabledReason
    ? { kind: 'disabled', reason: disabledReason }
    : { kind: 'available' };
  const projectFileAvailability: ActionAvailability = disabledReason || canUseProjectFiles
    ? availability
    : { kind: 'disabled', reason: 'Portable Set files and connected project locations are temporarily unavailable for this account.' };
  const onDevice = (reason: string): ActionAvailability => (localSetId ? availability : { kind: 'disabled', reason });
  const action = (fields: ActionFields): ActionDescriptor => ({
    supportedObjectKinds: [item.kind],
    supportedSources: sources,
    revisionPolicy: 'none',
    requiredPermission: 'guest',
    scope: 'object',
    availability,
    commitment: 'none',
    automation: human(),
    ...fields,
  });
  const actions: ActionDescriptor[] = [];

  if (availableActions.includes('continue')) {
    actions.push(action({
      id: 'library.continue', label: 'Continue in Studio', ownerFeature: 'studio-documents', hierarchy: 'primary',
      revisionPolicy: 'current-required', requiredPermission: 'member', result: 'navigation',
    }));
  }

  if (availableActions.includes('open')) {
    // The Desk opens campaign and published work in a tool beside the Desk; the Library navigates to it.
    const opensTool = place === 'desk' && !localSetId && Boolean(references.campaignId || references.pipelineLineageId);
    actions.push(action({
      id: 'library.open', label: openLabel(item, place), ownerFeature: openOwner(item), hierarchy: 'primary',
      // Opening checks out the provider's current revision; it does not require the
      // Library index to have already resolved one. Keep the authored-work path
      // available when a provider row is otherwise readable.
      requiredPermission: openPermission(item),
      // The Desk always offered Open; in the Library, provider files wait for project files.
      availability: place === 'desk' || localSetId || references.localTemplateId || references.campaignId || references.pipelineLineageId
        ? availability : projectFileAvailability,
      commitment: references.driveFileId ? 'permission' : 'none',
      automation: openAutomation(item),
      result: opensTool ? 'tool-opened' : 'navigation',
    }));
  }

  if (item.kind === 'set') {
    actions.push(action({
      id: 'library.generate', label: 'Generate cards', ownerFeature: 'card-generator', hierarchy: 'supporting',
      requiredPermission: localSetId ? 'guest' : 'member', result: 'tool-opened',
      availability: onDevice('Open this work on the device before generating cards.'),
    }));
    actions.push(action({
      id: 'library.export', label: 'Export', ownerFeature: 'card-generator', hierarchy: 'overflow',
      requiredPermission: localSetId ? 'guest' : 'member', result: 'tool-opened',
      availability: onDevice('Open this work on the device before exporting it.'),
    }));
  }

  if (availableActions.includes('save-move')) {
    const localWork = localSetId || references.localFolderWorkId || references.localFolder;
    actions.push(action({
      id: 'library.save-move', label: 'Save & move', ownerFeature: 'storage-management', hierarchy: 'supporting',
      requiredPermission: localWork ? 'guest' : 'member', availability: projectFileAvailability, result: 'tool-opened',
    }));
  }

  if (localSetId && canContribute) {
    actions.push(createSendToPipelineActionDescriptor({ id: 'library.send-pipeline', objectKind: 'set', sources }));
  }

  if (localSetId) {
    actions.push(action({ id: 'library.review-updates', label: 'Review updates', ownerFeature: 'project', hierarchy: 'overflow', result: 'tool-opened' }));
    actions.push(action({ id: 'library.download', label: 'Download Set', ownerFeature: 'project', hierarchy: 'overflow', result: 'download' }));
    actions.push(action({ id: 'library.rename', label: 'Rename', ownerFeature: 'project', hierarchy: 'overflow', result: 'tool-opened' }));
  }

  if (availableActions.includes('duplicate')) {
    actions.push(action({
      id: 'library.duplicate', label: 'Duplicate', ownerFeature: localSetId ? 'project' : 'card-generator', hierarchy: 'overflow', result: 'mutation',
    }));
  }

  if (availableActions.includes('view-source')) {
    actions.push(action({
      id: 'library.view-source', label: 'View source', ownerFeature: references.personalAssetId ? 'personal-library' : 'project',
      supportedSources: ['google-drive'], requiredPermission: 'member', hierarchy: actions.length === 0 ? 'primary' : 'supporting',
      automation: human('provider'), result: 'provider-handoff',
    }));
  }

  if (availableActions.includes('manage-storage')) {
    actions.push(action({
      id: 'library.manage-location', label: 'Manage locations', ownerFeature: 'storage-management',
      requiredPermission: references.localFolder ? 'guest' : 'member', hierarchy: actions.length === 0 ? 'primary' : 'overflow',
      result: options.manageLocationResult ?? 'navigation',
    }));
  }

  if (availableActions.includes('delete-copy')) {
    const trashable = localSetId || references.driveFileId || references.localFolderCopy;
    const providerOwned = references.driveFileId && !localSetId && !references.localTemplateId;
    actions.push(action({
      id: 'library.delete-copy', label: 'Trash', ownerFeature: 'storage-management', hierarchy: 'overflow',
      revisionPolicy: references.driveFileId ? 'conflict-safe' : 'none',
      requiredPermission: localSetId || references.localTemplateId || references.localFolderCopy ? 'guest' : 'member',
      availability: !disabledReason && !trashable ? { kind: 'disabled', reason: 'Manage local-folder files in your file manager.' } : availability,
      commitment: 'destructive', automation: human(providerOwned ? 'provider' : 'cardforge'), result: 'tool-opened',
    }));
  }

  return actions;
};
