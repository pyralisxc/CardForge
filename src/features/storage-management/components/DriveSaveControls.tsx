"use client";

import { Button } from '@/components/ui/button';
import { createGoogleDriveConnectHref } from '@/features/project/client/googleDriveConnect';
import {
  shouldOfferGoogleDriveReconciliation,
  type GoogleDriveWorkingSessionPhase,
  type GoogleDriveWorkingSessionState,
} from '@/features/project/client/provider-google-drive';

/** What a Drive-linked Set can do about saving right now, shared by the Desk and the Library. */
export interface DriveSaveStatus {
  phase: GoogleDriveWorkingSessionPhase;
  message: string;
  needsAttention: boolean;
  /** Present when this viewer may save this Set to Drive. */
  onSave?: () => void;
  canSave: boolean;
  onRepair?: () => void;
  reconnectHref?: string;
  onReconcile?: () => void;
  onSaveNewCopy?: () => void;
  onKeepInBrowser?: () => void;
}

interface DriveSaveSession {
  state: GoogleDriveWorkingSessionState;
  saveNow: () => Promise<unknown>;
  repairLink: () => Promise<unknown>;
  reconcile: () => Promise<unknown>;
  saveNewCopy: () => Promise<unknown>;
  keepInBrowser: () => Promise<unknown>;
}

const needsAttention = (phase: GoogleDriveWorkingSessionPhase) => (
  phase === 'offline' || phase === 'read-only' || phase === 'remote-changed'
  || phase === 'recovery-required' || phase === 'trashed' || phase === 'error'
);

/** One reading of the Drive working session into the save controls both places show. */
export const getDriveSaveStatus = (session: DriveSaveSession, options: {
  /** The viewer is signed in, may use project files, and the Set has a Drive file. */
  canUseDrive: boolean;
  /** Google account name to pre-fill when the link needs a new sign-in. */
  connectHint?: string | null;
  onKeptInBrowser?: () => void;
}): DriveSaveStatus | null => {
  const { state } = session;
  if (state.phase === 'unlinked') return null;
  const reconnect = Boolean(state.needsReconnect);
  return {
    phase: state.phase,
    message: state.message,
    needsAttention: needsAttention(state.phase),
    onSave: options.canUseDrive ? () => { void session.saveNow(); } : undefined,
    canSave: state.phase === 'clean' || state.phase === 'dirty',
    onRepair: state.phase === 'recovery-required' ? () => { void session.repairLink(); } : undefined,
    reconnectHref: reconnect
      ? createGoogleDriveConnectHref(state.receipt?.accountId ? { account: state.receipt.accountId } : { hint: options.connectHint ?? null })
      : undefined,
    onReconcile: shouldOfferGoogleDriveReconciliation(state.phase) && !reconnect ? () => { void session.reconcile(); } : undefined,
    onSaveNewCopy: state.phase === 'trashed' ? () => { void session.saveNewCopy(); } : undefined,
    onKeepInBrowser: state.phase === 'trashed' ? () => { void session.keepInBrowser().then(() => options.onKeptInBrowser?.()); } : undefined,
  };
};

interface DriveSaveControlsProps {
  status: DriveSaveStatus;
  /** `compact` sits beside the Set name on the Desk; `panel` is the Library's Set view. */
  density: 'compact' | 'panel';
  /** The Desk shows Save in its toolbar instead. */
  showSave?: boolean;
}

/** The Drive repair and recovery buttons, the same on the Desk and in the Library. */
export function DriveSaveControls({ status, density, showSave = density === 'panel' }: DriveSaveControlsProps) {
  const compact = density === 'compact';
  const buttonProps = compact
    ? { size: 'sm' as const, variant: 'ghost' as const, className: 'h-7 min-h-7 px-2 text-[0.66rem]' }
    : { variant: 'outline' as const };
  return <>
    {showSave ? <Button type="button" {...buttonProps} disabled={!status.onSave || !status.canSave} onClick={status.onSave}>Save to Google Drive</Button> : null}
    {status.onRepair ? <Button type="button" {...buttonProps} onClick={status.onRepair}>Repair link</Button> : null}
    {status.reconnectHref ? <Button asChild {...buttonProps}><a href={status.reconnectHref}>Reconnect Google Drive</a></Button> : null}
    {status.onSaveNewCopy ? <Button type="button" {...buttonProps} onClick={status.onSaveNewCopy}>Save a new copy to Drive</Button> : null}
    {status.onKeepInBrowser ? <Button type="button" {...buttonProps} onClick={status.onKeepInBrowser}>Keep in this browser only</Button> : null}
    {status.onReconcile ? <Button type="button" {...buttonProps} onClick={status.onReconcile}>Check Drive</Button> : null}
  </>;
}
