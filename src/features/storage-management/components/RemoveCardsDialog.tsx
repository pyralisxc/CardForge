"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface RemoveCardsDialogProps {
  open: boolean;
  /** How many cards will be removed. */
  count: number;
  /** The card's name, when one named card is removed. */
  cardName?: string;
  /** Selected cards the current filters hide; the Desk counts them so nothing is removed unseen. */
  hiddenCount?: number;
  onOpenChange: (open: boolean) => void;
  /** Runs the removal. Each place keeps its own change check (the Library re-checks the card's edit session). */
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

/** One dialog for removing one card or many, on the Desk and in the Library. */
export function RemoveCardsDialog({ open, count, cardName, hiddenCount = 0, onOpenChange, onConfirm, onCloseAutoFocus }: RemoveCardsDialogProps) {
  const one = count === 1;
  const subject = one ? (cardName ?? 'this card') : `${count} cards`;
  const hidden = hiddenCount > 0
    ? ` This includes ${hiddenCount} selected Card${hiddenCount === 1 ? '' : 's'} hidden by the current filters.`
    : '';
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="border-[var(--cf-border-strong)] bg-[var(--cf-surface)] text-[var(--cf-text)]" onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {subject} from the Set?</AlertDialogTitle>
          <AlertDialogDescription className="leading-6 text-[var(--cf-text-muted)]">
            {one ? 'The card and its data' : 'The selected cards and their data'} will be removed from this local Set.{hidden} Reusable Templates and other cards remain available.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={onConfirm}>
            Remove {one ? 'card' : 'cards'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
