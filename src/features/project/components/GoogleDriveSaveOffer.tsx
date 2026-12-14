"use client";

import { useState } from 'react';
import { useUser } from '@clerk/nextjs';
import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';

import { chooseGoogleDriveFolderForSets, createGoogleDriveProjectFolder } from '../client/googleDriveFolderPicker';
import {
  createGoogleDriveConnectHref,
  createSignInHref,
  getGoogleSignInEmail,
  GOOGLE_DRIVE_TRUST_LINE,
} from '../client/googleDriveConnect';
import { GOOGLE_DRIVE_ROOT_FOLDER_NAME } from '../model/googleDriveProject';
import styles from './ProjectWorkLocationDialog.module.css';

export interface GoogleDriveSaveOfferProps {
  isSignedIn: boolean;
  /** A Google account is linked, with or without a folder. */
  driveLinked: boolean;
  /** The link exists but Google no longer accepts it. */
  driveNeedsReconnect: boolean;
  linkedEmail?: string | null;
  onFolderReady?: () => void;
  /** Google's Picker is open; the host dialog should stop trapping focus and clicks. */
  onPickingChange?: (picking: boolean) => void;
}

/**
 * The Drive row's offer at the moment someone chooses where work goes. Guests
 * see that Drive comes with a free account; signed-in people connect in one
 * Google screen after one CardForge line; a link without a folder gets one.
 */
export function GoogleDriveSaveOffer(props: GoogleDriveSaveOfferProps) {
  if (!props.isSignedIn) {
    return (
      <div className={styles.driveOffer}>
        <span>Comes with a free CardForge account.</span>
        <Button asChild size="sm" variant="outline"><a href={createSignInHref()}>Sign in</a></Button>
      </div>
    );
  }
  return <SignedInGoogleDriveSaveOffer {...props} />;
}

function SignedInGoogleDriveSaveOffer({ driveLinked, driveNeedsReconnect, linkedEmail = null, onFolderReady, onPickingChange }: GoogleDriveSaveOfferProps) {
  const { user } = useUser();
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<'create' | 'choose' | null>(null);
  const googleEmail = getGoogleSignInEmail(user);

  if (driveLinked && driveNeedsReconnect) {
    return (
      <div className={styles.driveOffer}>
        <span>Google Drive needs reconnecting{linkedEmail ? ` for ${linkedEmail}` : ''}. Your work stays safe in this browser.</span>
        <Button asChild size="sm"><a href={createGoogleDriveConnectHref({ hint: linkedEmail })}>Reconnect</a></Button>
      </div>
    );
  }

  if (driveLinked) {
    const finish = (title: string) => {
      toast({ title, description: 'Choose Google Drive again to save this Set there.' });
      onFolderReady?.();
    };
    return (
      <div className={styles.driveOffer}>
        <span>Pick where CardForge keeps Sets in your Drive.</span>
        <div className={styles.driveOfferActions}>
          <Button type="button" size="sm" disabled={busy !== null} onClick={() => {
            setBusy('create');
            void createGoogleDriveProjectFolder(GOOGLE_DRIVE_ROOT_FOLDER_NAME)
              .then(() => finish(`“${GOOGLE_DRIVE_ROOT_FOLDER_NAME}” folder ready in My Drive`))
              .catch((error: unknown) => toast({ title: 'Drive folder was not made', description: error instanceof Error ? error.message : 'Try again from Locations.', variant: 'destructive' }))
              .finally(() => setBusy(null));
          }}>{busy === 'create' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}Make a CardForge folder</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => {
            setBusy('choose');
            onPickingChange?.(true);
            void chooseGoogleDriveFolderForSets()
              .then((chosen) => {
                if (!chosen) return;
                const added = chosen.existingAdded ? ` with ${chosen.existingAdded} existing Set${chosen.existingAdded === 1 ? '' : 's'}` : '';
                finish(`Sets will go in “${chosen.folder.name}”${added}`);
              })
              .catch((error: unknown) => toast({ title: 'Drive folder was not chosen', description: error instanceof Error ? error.message : 'Try again from Locations.', variant: 'destructive' }))
              .finally(() => { setBusy(null); onPickingChange?.(false); });
          }}>{busy === 'choose' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}Choose a folder</Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.driveOffer}>
      <span>{googleEmail ? `Save to Google Drive as ${googleEmail}.` : 'Save to your Google Drive.'}</span>
      {confirming ? <>
        <span className={styles.driveTrustLine}>{GOOGLE_DRIVE_TRUST_LINE}</span>
        <div className={styles.driveOfferActions}>
          <Button asChild size="sm"><a href={createGoogleDriveConnectHref({ hint: googleEmail })}>Continue with Google</a></Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>Not now</Button>
        </div>
      </> : <Button type="button" size="sm" onClick={() => setConfirming(true)}>Use Google Drive</Button>}
    </div>
  );
}
