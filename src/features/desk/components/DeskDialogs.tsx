"use client";

import { PipelineHeartToggle } from '@/features/pipeline/client/engagement';
import { NewSetDialog } from '@/features/project/client/new-set';
import { RemoveCardsDialog } from '@/features/storage-management/client';

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import type { DisplayCard } from '@/domain/rendering';
import type { CardForgeCatalogManifest } from '@/features/pipeline/client';

import type { ArtifactSelectionScope } from '../model/focusedArtifactLayout';

interface DeskDialogsProps {
  createOpen: boolean;
  publishedSets: CardForgeCatalogManifest['sets']['items'];
  publishedSetsLoading: boolean;
  publishedSetsFailure: string | null;
  creatingPublishedSetId: string | null;
  dirtyCloseRequested: boolean;
  dirtyCloseToDesk?: boolean;
  dirtyToolName?: string;
  pendingDeleteCards: DisplayCard[];
  selectionScope: ArtifactSelectionScope;
  onDirtyCloseOpenChange: (open: boolean) => void;
  onConfirmDirtyClose: () => void;
  onCreateOpenChange: (open: boolean) => void;
  onCreateWork: (openDesign: boolean) => void;
  onSetFileOpened: (setId: string) => void;
  onCreatePublishedSet: (set: CardForgeCatalogManifest['sets']['items'][number]) => void;
  onRetryPublishedSets: () => void;
  onDeleteCardsOpenChange: (open: boolean) => void;
  onConfirmDeleteCards: () => void;
}

export function DeskDialogs(props: DeskDialogsProps) {

  return <>
    <NewSetDialog {...props} renderPublishedSetHeart={(set, className) => set.submissionId ? <PipelineHeartToggle submissionId={set.submissionId} name={set.name} className={className} /> : null} />

    <RemoveCardsDialog open={props.pendingDeleteCards.length > 0} count={props.pendingDeleteCards.length} hiddenCount={props.selectionScope.hidden} onOpenChange={props.onDeleteCardsOpenChange} onConfirm={props.onConfirmDeleteCards} />
    <AlertDialog open={props.dirtyCloseRequested} onOpenChange={props.onDirtyCloseOpenChange}><AlertDialogContent className="border-[var(--cf-border-strong)] bg-[var(--cf-surface)] text-[var(--cf-text)]"><AlertDialogHeader><AlertDialogTitle>{props.dirtyCloseToDesk ? 'Return to Desk with unsaved changes?' : `Close ${props.dirtyToolName ?? 'Design'} with unsaved changes?`}</AlertDialogTitle><AlertDialogDescription className="leading-6 text-[var(--cf-text-muted)]">{props.dirtyCloseToDesk ? 'Returning to Desk closes the open tools and discards their unsaved drafts. Your saved Sets, cards, and Templates stay unchanged.' : 'Save your changes before closing to keep them. Closing will leave your saved work unchanged.'}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep editing</AlertDialogCancel><AlertDialogAction onClick={props.onConfirmDirtyClose}>{props.dirtyCloseToDesk ? 'Discard & return to Desk' : `Close ${props.dirtyToolName ?? 'Design'}`}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </>;
}
