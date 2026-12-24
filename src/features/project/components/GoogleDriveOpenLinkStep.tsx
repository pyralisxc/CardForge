"use client";

import { useState } from 'react';

import { Button } from '@/components/ui/button';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';

import { switchCardforgeAccount } from '../client/googleDriveConnect';
import { DRIVE_OPEN_PATH as OPEN_PATH } from '../model/googleDriveOpen';
import { GoogleDriveLinkStep } from './GoogleDriveLinkStep';

export type GoogleDriveOpenLinkReason = 'link' | 'reconnect';

const clearOpenLinkFromAddress = () => {
  const url = new URL(window.location.href);
  url.searchParams.delete('driveLink');
  url.searchParams.delete('driveLinkReason');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
};

/**
 * Drive's "Open with CardForge" from a Google account this CardForge account
 * hasn't linked (or whose link Google stopped accepting). The Desk asks once,
 * with the same link step as every other gate, before Google's screen.
 */
export function GoogleDriveOpenLinkStep({ rawState, reason, accountLabel = null }: {
  rawState: string;
  reason: GoogleDriveOpenLinkReason;
  /** The CardForge account signed in, read on the server so it shows on first paint. */
  accountLabel?: string | null;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(true);
  const [switching, setSwitching] = useState(false);
  const openPath = `${OPEN_PATH}?${new URLSearchParams({ state: rawState }).toString()}`;
  const continueHref = `${OPEN_PATH}?${new URLSearchParams({ state: rawState, link: '1' }).toString()}`;

  const notNow = () => {
    setOpen(false);
    clearOpenLinkFromAddress();
    toast({ title: 'The file wasn’t opened', description: 'It stays in Google Drive. Open it again from Drive whenever you like.' });
  };

  const reconnect = reason === 'reconnect';
  const account = accountLabel ? <strong>{accountLabel}</strong> : 'your CardForge account';

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) notNow(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{reconnect ? 'Sign in to Google again to open this file' : 'Link this Google Drive to open the file'}</DialogTitle>
          <DialogDescription>
            {reconnect
              ? 'Google needs a fresh sign-in for this Drive. Sign in once and the file opens.'
              : <>This Drive isn’t linked to {account} yet.</>}
          </DialogDescription>
        </DialogHeader>
        <GoogleDriveLinkStep
          continueLabel={reconnect ? 'Sign in to Google' : 'Link this Drive'}
          continueHref={continueHref}
          stacked
          otherAction={reconnect ? undefined : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={switching}
              onClick={() => {
                if (switchCardforgeAccount(openPath)) { setSwitching(true); return; }
                toast({ title: 'CardForge is still loading', description: 'Try “Use another CardForge account” again in a moment.' });
              }}
            >{switching ? 'Signing out…' : 'Use another CardForge account'}</Button>
          )}
          onNotNow={notNow}
        />
      </DialogContent>
    </Dialog>
  );
}
