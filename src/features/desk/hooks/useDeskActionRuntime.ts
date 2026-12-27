"use client";

import { useToast } from '@/components/ui/use-toast';
import { useState } from 'react';
import {
  createActionDefinition,
  createActionRuntime,
  type ActionDescriptor,
  type ActionOperationResult,
} from '@/features/app-shell/client/environment';
import type { AccountExperienceProjection } from '@/features/account/client/experience';
import { createSendToPipelineActionDefinition } from '@/features/pipeline/client';
import type { AccountLibraryItem } from '@/features/storage-management/client';

import { getWorkActions, workDetailRecord, zoneAction } from '../model/desk';

interface DeskActionCommands {
  createWork: () => void;
  reviewWork: (item: AccountLibraryItem) => void;
  reviewUpdates: (setId: string) => void;
  focusWork: (item: AccountLibraryItem) => ActionOperationResult;
  openRemoteWork: (item: AccountLibraryItem) => Promise<ActionOperationResult>;
  openGenerate: (setId: string) => void;
  openOutput: (setId: string) => void;
  openLocation: (item: AccountLibraryItem) => void;
  openPipeline: (setId: string) => void;
  renameWork: (item: AccountLibraryItem) => void;
  downloadSet: (setId: string) => Promise<void>;
  duplicateWork: (item: AccountLibraryItem) => string;
  deleteWork: (item: AccountLibraryItem) => void;
  manageLocation: () => ActionOperationResult;
}

interface DeskActionRuntimeOptions {
  experience: AccountExperienceProjection;
  focusedItem: AccountLibraryItem | null;
  inspectorItem: AccountLibraryItem | null;
  commands: DeskActionCommands;
}

export function createDeskActionDefinitions({ experience, commands, item: actionItem }: Pick<DeskActionRuntimeOptions, 'experience' | 'commands'> & { item: AccountLibraryItem | null }) {
  const descriptors: ActionDescriptor[] = actionItem
    ? getWorkActions(actionItem, true, experience.contributor.canSubmit, experience.capabilities.canUseProjectFiles, experience.owner && experience.signedIn)
    : [zoneAction('desk.create-set', 'New Set', 'tool-opened')];
  const requireItem = () => { if (!actionItem) throw new Error('Choose a Desk object first.'); return actionItem; };
  const requireSet = () => { const item = requireItem(); if (!item.references.localSetId) throw new Error('Open this Set in the browser first.'); return item.references.localSetId; };
  const operations: Record<string, () => ActionOperationResult | Promise<ActionOperationResult>> = {
    'desk.review-manage': () => { const item = requireItem(); if (!experience.owner || !experience.signedIn || !item.references.pipelineReviewTarget) throw new Error('Exact Owner review is unavailable. Refresh Desk.'); commands.reviewWork(item); return {kind:'tool-opened',toolId:'review-manage'}; },
    'desk.create-set': () => { commands.createWork(); return { kind: 'tool-opened', toolId: 'create-set' }; },
    'library.review-updates': () => { commands.reviewUpdates(requireSet()); return { kind: 'tool-opened', toolId: 'set-updates' }; },
    'library.open': () => { const item = requireItem(); return item.references.localSetId ? commands.focusWork(item) : commands.openRemoteWork(item); },
    'library.continue': () => commands.openRemoteWork(requireItem()),
    'library.generate': () => { commands.openGenerate(requireSet()); return { kind: 'tool-opened', toolId: 'generate' }; },
    'library.export': () => { commands.openOutput(requireSet()); return { kind: 'tool-opened', toolId: 'output' }; },
    'library.save-move': () => { commands.openLocation(requireItem()); return { kind: 'tool-opened', toolId: 'locations' }; },
    'library.download': async () => { const setId = requireSet(); await commands.downloadSet(setId); return { kind: 'download', fileName: setId }; },
    'library.rename': () => { commands.renameWork(requireItem()); return { kind: 'tool-opened', toolId: 'rename-set' }; },
    'library.duplicate': () => ({ kind: 'mutation', changedIds: [commands.duplicateWork(requireItem())] }),
    'desk.manage-location': commands.manageLocation,
    'library.manage-location': () => { commands.openLocation(requireItem()); return { kind: 'tool-opened', toolId: 'locations' }; },
    'library.delete-copy': () => { const item = requireItem(); commands.deleteWork(item); return { kind: 'tool-opened', toolId: item.references.localSetId ? 'delete-set-confirmation' : 'delete-copy-confirmation' }; },
    'library.view-source': () => { const item = requireItem(); if (!item.webViewLink) throw new Error('This object has no provider source link.'); window.open(item.webViewLink, '_blank', 'noopener,noreferrer'); return { kind: 'provider-handoff', href: item.webViewLink }; },
  };
  const definitions = descriptors.map((descriptor) => {
    if (descriptor.id === 'library.send-pipeline' && actionItem?.references.localSetId) {
      return createSendToPipelineActionDefinition({
        id: 'library.send-pipeline',
        objectKind: 'set',
        sources: descriptor.supportedSources,
        execute: () => commands.openPipeline(actionItem.references.localSetId!),
      });
    }
    const execute = operations[descriptor.id];
    if (!execute) throw new Error(`Desk action ${descriptor.id} has no registered execution owner.`);
    return createActionDefinition(descriptor, async () => execute());
  });
  return definitions;
}

export function useDeskActionRuntime({ experience, focusedItem, inspectorItem, commands }: DeskActionRuntimeOptions) {
  const { toast } = useToast();
  const [failure, setFailure] = useState<{ itemId: string; message: string } | null>(null);
  const actionItem = inspectorItem ?? focusedItem;
  const definitions = createDeskActionDefinitions({experience, commands, item:actionItem});
  const runForItem = (item: AccountLibraryItem | null, action: ActionDescriptor) => {
    setFailure(null);
    const runtime = createActionRuntime(createDeskActionDefinitions({experience, commands, item}));
    void runtime.execute(action.id, {targetIds:item ? [item.references.localSetId ?? item.id] : []}).catch((error:unknown)=>{
      if (item) setFailure({ itemId: item.id, message: error instanceof Error ? error.message : 'The selected Desk action is unavailable.' });
      toast({title:'Action could not be completed',description:error instanceof Error ? error.message : 'The selected Desk action is unavailable.',variant:'destructive'});
    });
  };

  return {
    actionError: failure?.itemId === inspectorItem?.id ? failure?.message : null,
    actions: definitions.map((definition) => definition.descriptor),
    detail: inspectorItem ? workDetailRecord(inspectorItem) : null,
    runAction: (action: ActionDescriptor) => runForItem(action.id === 'desk.create-set' ? null : actionItem, action),
    runWorkAction: (item: AccountLibraryItem, action: ActionDescriptor) => runForItem(item, action),
  };
}
