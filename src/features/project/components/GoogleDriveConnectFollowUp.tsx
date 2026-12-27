"use client";

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';

import { loadGoogleDriveConnection, readGoogleDriveConnectResult } from '../client/googleDriveConnect';
import { chooseGoogleDriveFolderForSets, createGoogleDriveProjectFolder } from '../client/googleDriveFolderPicker';
import { isGoogleDrivePickerTarget } from '../client/googleDrivePicker';
import { GOOGLE_DRIVE_ROOT_FOLDER_NAME, type GoogleDriveProjectConnectionSummary } from '../model/googleDriveProject';
import { DEFAULT_WORK_LOCATION_PREFERENCE, toDefaultWorkLocationPreference } from '../model/workLocations';
import { writeProjectPreference } from '../persistence/preferences';

type Step = 'folder' | 'default' | null;

const UNCHANGED = 'Your work and any existing Drive link are unchanged.';

const clearResultFromAddress = () => {
  const url = new URL(window.location.href);
  url.searchParams.delete('storage');
  url.searchParams.delete('message');
  url.searchParams.delete('driveAccount');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
};

/**
 * What happens right after Google sends someone back: a linked account gets a
 * folder (one tap) and the one question of whether new Sets should save to
 * Drive. The default stays this browser unless they say yes. A cancel or a
 * failure is announced in plain words where no page notice already says it.
 */
export function GoogleDriveConnectFollowUp({ announceResult = true }: { announceResult?: boolean }) {
  const { toast } = useToast();
  const [step, setStep] = useState<Step>(null);
  const [connection, setConnection] = useState<GoogleDriveProjectConnectionSummary | null>(null);
  const [busy, setBusy] = useState<'create' | 'choose' | 'default' | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = readGoogleDriveConnectResult(params);
    if (!result) return;
    if (result !== 'connected') {
      if (!announceResult) return;
      toast(result === 'cancelled'
        ? { title: 'Google Drive wasn’t connected', description: UNCHANGED }
        : { title: 'Google Drive wasn’t connected', description: params.get('message')?.slice(0, 240) || UNCHANGED, variant: 'destructive' });
      clearResultFromAddress();
      return;
    }
    let cancelled = false;
    // The account just linked, when the return names it; otherwise the first-linked one.
    void loadGoogleDriveConnection(params.get('driveAccount'))
      .then((summary) => {
        if (cancelled || !summary.connected) return;
        // Where a page notice keeps the result in the address, ask once per
        // connection (each connect stamps lastVerifiedAt), not on every reload.
        const shownKey = `cardforge-drive-follow-up:${summary.lastVerifiedAt ?? ''}`;
        try {
          if (!announceResult && summary.lastVerifiedAt && window.sessionStorage.getItem(shownKey)) return;
          window.sessionStorage.setItem(shownKey, '1');
        } catch { /* Without session storage the question may repeat; nothing is lost. */ }
        setConnection(summary);
        setStep(summary.rootFolderId ? 'default' : 'folder');
      })
      .catch(() => { /* The Locations notice still reports the link; the follow-up is optional. */ });
    if (announceResult) clearResultFromAddress();
    return () => { cancelled = true; };
  }, [announceResult, toast]);

  const close = () => { setStep(null); setBusy(null); };

  const folderReady = () => { setBusy(null); setStep('default'); };

  const chooseDefault = async (useDrive: boolean) => {
    if (!useDrive) { close(); return; }
    setBusy('default');
    try {
      await writeProjectPreference(
        DEFAULT_WORK_LOCATION_PREFERENCE,
        toDefaultWorkLocationPreference('google-drive', { accountId: connection?.accountId, email: connection?.displayName }),
        { suppressWriteErrors: false },
      );
      toast({ title: 'New Sets will save to Google Drive', description: 'You can change this any time in Save & move.' });
      close();
    } catch {
      setBusy(null);
      toast({ title: 'The default wasn’t changed', description: 'This browser didn’t save the preference. New Sets stay in this browser.', variant: 'destructive' });
    }
  };

  const linkedAs = connection?.displayName ? ` as ${connection.displayName}` : '';

  return (
    <Dialog open={step !== null} onOpenChange={(open) => { if (!open) close(); }} modal={busy !== 'choose'}>
      <DialogContent onInteractOutside={(event) => {
        if (busy === 'choose' || isGoogleDrivePickerTarget(event.target)) event.preventDefault();
      }}>
        {step === 'folder' ? <>
          <DialogHeader>
            <DialogTitle>Google Drive is linked{linkedAs}</DialogTitle>
            <DialogDescription>Where should CardForge keep your Sets in Drive?</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="button" disabled={busy !== null} onClick={() => {
              setBusy('create');
              void createGoogleDriveProjectFolder(GOOGLE_DRIVE_ROOT_FOLDER_NAME, connection?.accountId ?? null)
                .then(folderReady)
                .catch((error: unknown) => { setBusy(null); toast({ title: 'Drive folder wasn’t made', description: error instanceof Error ? error.message : 'Try again from Profile → Connected accounts.', variant: 'destructive' }); });
            }}>{busy === 'create' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}Make a “{GOOGLE_DRIVE_ROOT_FOLDER_NAME}” folder in My Drive</Button>
            <Button type="button" variant="outline" disabled={busy !== null} onClick={() => {
              setBusy('choose');
              void chooseGoogleDriveFolderForSets(connection?.accountId ?? null)
                .then((chosen) => { if (chosen) folderReady(); else setBusy(null); })
                .catch((error: unknown) => { setBusy(null); toast({ title: 'Drive folder wasn’t chosen', description: error instanceof Error ? error.message : 'Try again from Profile → Connected accounts.', variant: 'destructive' }); });
            }}>{busy === 'choose' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}Choose a folder</Button>
            <Button type="button" variant="ghost" disabled={busy !== null} onClick={close}>Later</Button>
          </DialogFooter>
        </> : null}
        {step === 'default' ? <>
          <DialogHeader>
            <DialogTitle>Save new Sets to Google Drive?</DialogTitle>
            <DialogDescription>Google Drive is linked{linkedAs}. If you say no, new Sets stay in this browser, and you can still save any Set to Drive.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button type="button" disabled={busy !== null} onClick={() => { void chooseDefault(true); }}>{busy === 'default' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}Yes, save to Drive</Button>
            <Button type="button" variant="outline" disabled={busy !== null} onClick={() => { void chooseDefault(false); }}>Keep this browser</Button>
          </DialogFooter>
        </> : null}
      </DialogContent>
    </Dialog>
  );
}
