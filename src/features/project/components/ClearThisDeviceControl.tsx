'use client';

import { useContext, useState } from 'react';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { clearAccountDeviceData } from '../client/clearAccountDeviceData';
import { downloadCardSetPackage } from '../client/projectSetDownload';
import { getProjectPersistenceScope } from '../persistence/projectPersistenceScope';
import { useProjectStore } from '../store/workspaceStore';
import { ProjectFilesAvailableContext } from './clearDeviceContexts';

type BackupState = 'saved' | 'failed';

/** Pure so the wording and the typed phrase are tested in one place. */
export const getClearDevicePhrase = (unbackedSetCount: number): string => (
  unbackedSetCount === 0 ? 'clear this device' : `delete ${unbackedSetCount} ${unbackedSetCount === 1 ? 'set' : 'sets'}`
);

/**
 * Shared-computer exit: backs up Sets as .cardforge files, then removes this account's
 * data from this browser and signs out. Nothing is removed until the person types a phrase
 * that names how many Sets have no backup made in this dialog.
 */
export function ClearThisDeviceControl() {
  const filesAvailable = useContext(ProjectFilesAvailableContext);
  const sets = useProjectStore((state) => state.cardSets);
  const [open, setOpen] = useState(false);
  const [backups, setBackups] = useState<Record<string, BackupState>>({});
  const [busy, setBusy] = useState<'backup' | 'clear' | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);

  const scope = getProjectPersistenceScope();
  if (!scope.startsWith('account:')) return null;

  const unbacked = sets.filter((set) => backups[set.id] !== 'saved');
  const phrase = getClearDevicePhrase(unbacked.length);
  const confirmed = typed.trim().toLowerCase() === phrase;

  const reset = (next: boolean) => {
    if (busy) return;
    setOpen(next);
    if (!next) { setBackups({}); setTyped(''); setError(null); }
  };

  const backUp = async () => {
    setBusy('backup'); setError(null);
    const next = { ...backups };
    for (const set of unbacked) {
      try {
        await downloadCardSetPackage(set.id);
        next[set.id] = 'saved';
      } catch (backupError) {
        next[set.id] = 'failed';
        setError(`“${set.name}” could not be backed up: ${backupError instanceof Error ? backupError.message : 'unknown error'}`);
      }
      setBackups({ ...next });
    }
    setBusy(null);
  };

  const clear = async () => {
    if (!confirmed || busy) return;
    setBusy('clear'); setError(null);
    try {
      // The loaded Clerk instance is the one place sign-out lives, so project code stays provider-free.
      const signOut = (window as unknown as { Clerk?: { signOut?: () => Promise<void> } }).Clerk?.signOut;
      if (!signOut) throw new Error('Sign-out is unavailable right now, so nothing was removed.');
      await clearAccountDeviceData(scope);
      await signOut.call((window as unknown as { Clerk: object }).Clerk);
      // Sign-out can flush one last autosave; remove it, then leave the account.
      await clearAccountDeviceData(scope).catch(() => 0);
      // A full reload, not a client navigation: the in-memory workspace must be discarded.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/');
    } catch (clearError) {
      setBusy(null);
      setError(`${clearError instanceof Error ? clearError.message : 'Clearing failed.'} Anything not removed is still on this device.`);
    }
  };

  return (
    <div className="mt-4 space-y-2 border border-[var(--cf-border)] p-3">
      <p className="font-semibold">Using a shared computer?</p>
      <p className="text-sm text-[var(--cf-text-muted)]">Back up your Sets, remove this account&apos;s work from this browser, and sign out.</p>
      <Button type="button" variant="outline" onClick={() => reset(true)}>Clear this device…</Button>
      <AlertDialog open={open} onOpenChange={reset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this account from this device?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>This permanently removes every Set, card, personal Template and uploaded artwork this account has saved <strong>in this browser</strong>, then signs you out. It cannot be undone.</p>
                <p>Sets saved to Google Drive or a linked folder, files you downloaded, and your account and plan are not touched. Close any other CardForge tabs first.</p>
                {sets.length === 0 ? <p>There are no Sets in this browser.</p> : (
                  <ul className="max-h-32 list-disc overflow-auto pl-5">
                    {sets.map((set) => (
                      <li key={set.id}>{set.name || 'Untitled Set'} — {backups[set.id] === 'saved' ? 'backup downloaded' : backups[set.id] === 'failed' ? 'backup failed' : 'no backup yet'}</li>
                    ))}
                  </ul>
                )}
                {sets.length > 0 && !filesAvailable ? <p role="note">Backup files are not available on your plan, so these Sets would be lost unless they already live in Drive or a folder.</p> : null}
                {error ? <p role="alert" className="text-destructive">{error}</p> : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {unbacked.length > 0 && filesAvailable ? (
            <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void backUp()}>
              {busy === 'backup' ? 'Downloading backups…' : `Download ${unbacked.length} backup${unbacked.length === 1 ? '' : 's'} (.cardforge)`}
            </Button>
          ) : null}
          <label className="grid gap-1 text-sm">
            <span>Type <strong>{phrase}</strong> to confirm</span>
            <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" disabled={busy !== null} />
          </label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy !== null}>Keep my work</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={!confirmed || busy !== null} onClick={() => void clear()}>
              {busy === 'clear' ? 'Clearing…' : 'Clear and sign out'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
