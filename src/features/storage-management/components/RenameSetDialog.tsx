"use client";

import { useState } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

import { SetRenameForm } from './SetRenameForm';

interface RenameSetDialogProps {
  setName: string;
  onRename: (name: string) => void;
  onClose: () => void;
}

/** The Library's way to rename a Set, using the same form the Desk shows inline. */
export function RenameSetDialog({ setName, onRename, onClose }: RenameSetDialogProps) {
  const [draft, setDraft] = useState(setName);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rename Set</DialogTitle>
          <DialogDescription>The new name shows wherever this Set appears.</DialogDescription>
        </DialogHeader>
        <SetRenameForm
          inputId="library-set-name"
          value={draft}
          onChange={setDraft}
          onSubmit={() => { onRename(draft); onClose(); }}
          onCancel={onClose}
        />
      </DialogContent>
    </Dialog>
  );
}
