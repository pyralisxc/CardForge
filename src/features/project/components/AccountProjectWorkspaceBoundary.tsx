'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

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
import { Button } from '@/components/ui/button';
import { EnvironmentArrivalSkeleton, WORKSPACE_ARRIVAL_COPY } from '@/features/app-shell/client/environment';
import { CardForgeWorkspaceState } from '@/components/ui/cardforge-presentation';
import { useToast } from '@/components/ui/use-toast';

import {
  prepareAccountProjectWorkspace,
  subscribeToAccountProjectWorkspaceIssues,
  type AccountProjectWorkspaceBoundaryProps,
  type AccountProjectWorkspaceIssue,
} from '../client/accountProjectWorkspace';
import {
  getRetainedGuestWorkSummary,
  importRetainedGuestWorkspaceAsCopy,
  RetainedGuestWorkChangedError,
  type RetainedGuestWorkSummary,
} from '../client/retainedGuestWorkspace';
import { readProjectPreference, writeProjectPreference } from '../persistence/preferences';
import { getProjectPersistenceScope } from '../persistence/projectPersistenceScope';
import { BrowserStorageAlerts } from './BrowserStorageAlerts';
import { ProjectFilesAvailableContext } from './clearDeviceContexts';

const RETAINED_GUEST_DISMISS_KEY = 'retained-guest-work-dismissed-revision';
type RetainedOffer = { summary: RetainedGuestWorkSummary; busy: boolean; notice: string | null; dismiss: () => void; add: () => void };
const RetainedGuestWorkContext = createContext<{ offer: RetainedOffer | null; inline: boolean; review: () => void } | null>(null);

function RetainedGuestOffer({ summary, busy, notice, dismiss, add }: RetainedOffer) {
  return <><div><p id="retained-guest-work-title" tabIndex={-1} className="font-semibold">Signed-out work is still available</p><p className="mt-1 text-sm leading-5 text-[var(--cf-text-muted)]">{summary.setCount} Set{summary.setCount === 1 ? '' : 's'}, {summary.cardCount} card{summary.cardCount === 1 ? '' : 's'}, and {summary.templateCount} personal Template{summary.templateCount === 1 ? '' : 's'} were kept separate when this existing account resumed. Add independent copies without replacing the work already in this account.</p>{summary.setNames.length ? <p className="mt-1 text-sm">Sets: {summary.setNames.slice(0, 5).join(', ')}{summary.setNames.length > 5 ? ` and ${summary.setNames.length - 5} more` : ''}</p> : null}{notice ? <p role="alert" className="mt-2 text-sm">{notice}</p> : null}</div><div className="flex shrink-0 flex-wrap gap-2"><Button type="button" variant="outline" disabled={busy} onClick={dismiss}>Keep separate</Button><Button type="button" disabled={busy} onClick={add}>{busy ? 'Adding…' : 'Add to this account'}</Button></div></>;
}

/** Entry in This device; the boundary remains the sole owner of the offer and import. */
export function RetainedGuestWorkControl() {
  const work = useContext(RetainedGuestWorkContext);
  if (!work?.offer) return null;
  return <div className="mt-4 space-y-3 border border-[var(--cf-border)] p-3">{work.inline ? <RetainedGuestOffer {...work.offer} /> : <><p className="font-semibold">Signed-out work on this device</p><p className="mt-1 text-sm text-[var(--cf-text-muted)]">Review the work kept separate from this account.</p><Button type="button" variant="outline" className="mt-3" onClick={work.review}>Review signed-out work</Button></>}</div>;
}

export function AccountProjectWorkspaceBoundary({
  children,
  persistenceScope,
  canUseProjectFiles,
}: AccountProjectWorkspaceBoundaryProps) {
  const { toast } = useToast();
  const [readyScope, setReadyScope] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [issue, setIssue] = useState<AccountProjectWorkspaceIssue | null>(null);
  const announcedIssues = useRef(new Set<string>());
  const [isIssueDialogOpen, setIsIssueDialogOpen] = useState(false);
  const [retainedGuestWork, setRetainedGuestWork] = useState<RetainedGuestWorkSummary | null>(null);
  const [showGuestOffer, setShowGuestOffer] = useState(false);
  const [showInlineGuestOffer, setShowInlineGuestOffer] = useState(false);
  const [guestNotice, setGuestNotice] = useState<string | null>(null);
  const [guestImportBusy, setGuestImportBusy] = useState(false);

  const bootstrap = useCallback(async (signal: AbortSignal) => {
    setReadyScope(null);
    setError(null);
    setRetainedGuestWork(null);
    setShowGuestOffer(false);
    setShowInlineGuestOffer(false);
    setGuestNotice(null);
    try {
      const { adoptedGuestWork } = await prepareAccountProjectWorkspace(persistenceScope, undefined, signal);
      if (!signal.aborted) {
        setReadyScope(persistenceScope);
        if (adoptedGuestWork) {
          toast({
            title: 'Signed-out work added to your account',
            description: 'Sets and Templates you made before signing in are now in this account. Nothing already in the account was replaced.',
          });
        }
      }
    } catch (bootstrapError) {
      if (signal.aborted) return;
      console.error('Unable to prepare the account workspace.', bootstrapError);
      setError(bootstrapError instanceof Error ? bootstrapError.message : 'The browser workspace could not be restored.');
    }
  }, [persistenceScope, toast]);

  useEffect(() => {
    const controller = new AbortController();
    void bootstrap(controller.signal);
    return () => controller.abort();
  }, [bootstrap, retry]);

  useEffect(() => {
    if (readyScope !== persistenceScope || !persistenceScope.startsWith('account:')) return;
    let cancelled = false;
    void Promise.all([
      getRetainedGuestWorkSummary(),
      readProjectPreference<string>(`${RETAINED_GUEST_DISMISS_KEY}:${persistenceScope}`),
    ]).then(([summary, dismissedFingerprint]) => {
      if (!cancelled) {
        setRetainedGuestWork(summary);
        setShowGuestOffer(Boolean(summary && summary.snapshotFingerprint !== dismissedFingerprint));
      }
    }).catch((guestError) => {
      if (!cancelled) console.warn('Unable to inspect retained signed-out work:', guestError);
    });
    return () => { cancelled = true; };
  }, [persistenceScope, readyScope]);

  useEffect(() => {
    announcedIssues.current.clear();
    setIssue(null);
    setIsIssueDialogOpen(false);
    return subscribeToAccountProjectWorkspaceIssues((nextIssue) => {
      const key = nextIssue.evidenceKey ?? nextIssue.kind;
      // Dismissal acknowledges this evidence, never authorizes a stale write.
      // Keep the persistent banner and explicit Review action available.
      if (announcedIssues.current.has(key)) return;
      announcedIssues.current.add(key);
      setIssue(nextIssue);
      setIsIssueDialogOpen(true);
    });
  }, [persistenceScope]);

  const reloadSavedWorkspace = () => window.location.reload();

  const dismissRetainedGuestWork = async () => {
    if (!retainedGuestWork) return;
    setGuestImportBusy(true);
    try {
      await writeProjectPreference(`${RETAINED_GUEST_DISMISS_KEY}:${persistenceScope}`, retainedGuestWork.snapshotFingerprint, { suppressWriteErrors: false });
      setShowGuestOffer(false);
      setShowInlineGuestOffer(false);
      setGuestNotice(null);
    } catch {
      toast({ title: 'Could not remember this choice', description: 'Your signed-out work remains separate. Try again or review it later.', variant: 'destructive' });
    } finally {
      setGuestImportBusy(false);
    }
  };

  const importRetainedGuestWork = async () => {
    setGuestImportBusy(true);
    try {
      if (!retainedGuestWork || !persistenceScope.startsWith('account:') || getProjectPersistenceScope() !== persistenceScope) throw new Error('The account changed. Reopen the intended account before adding signed-out work.');
      const result = await importRetainedGuestWorkspaceAsCopy({ scope: persistenceScope as `account:${string}`, snapshotFingerprint: retainedGuestWork.snapshotFingerprint });
      setRetainedGuestWork(null);
      setShowGuestOffer(false);
      setShowInlineGuestOffer(false);
      setGuestNotice(null);
      toast({
        title: 'Signed-out work added to this account',
        description: `${result.summary.setCount} Set${result.summary.setCount === 1 ? '' : 's'} opened as independent account copies.${result.consumed ? ' The imported signed-out snapshot was cleared.' : ' Newer signed-out work was detected and left separate for safety.'}`,
      });
      if (!result.consumed) {
        const latest = await getRetainedGuestWorkSummary().catch(() => null);
        setRetainedGuestWork(latest);
        setShowGuestOffer(Boolean(latest));
      }
    } catch (importError) {
      if (importError instanceof RetainedGuestWorkChangedError && getProjectPersistenceScope() === persistenceScope) {
        setRetainedGuestWork(importError.summary);
        setGuestNotice(importError.message);
      }
      toast({
        title: 'Signed-out work was not imported',
        description: importError instanceof Error ? importError.message : 'Existing account and signed-out work were left unchanged.',
        variant: 'destructive',
      });
    } finally {
      setGuestImportBusy(false);
    }
  };

  if (readyScope !== persistenceScope && !error) {
    // The same frame the route fallback and the Desk arrival show, so opening
    // the account reads as one loading screen rather than three in a row.
    return (
      <main data-workspace-restoring aria-busy="true" role="status" aria-label="Preparing CardForge Desk" className="relative min-h-screen bg-[var(--cf-canvas)] text-[var(--cf-text)]">
        <EnvironmentArrivalSkeleton {...WORKSPACE_ARRIVAL_COPY} />
      </main>
    );
  }

  if (readyScope !== persistenceScope) {
    return (
      <main className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] px-5 py-12 text-[var(--cf-text)]">
        <CardForgeWorkspaceState
          state="error"
          message="CardForge could not finish preparing this account workspace. Try again before editing."
          className="grid min-h-0 w-full max-w-md place-items-center text-center"
        />
        {error ? (
          <div className="grid max-w-md gap-3 text-center">
            <BrowserStorageAlerts canUseProjectFiles={canUseProjectFiles} workspaceReady={false} />
            <p role="alert" className="text-sm text-destructive">{error}</p>
            <Button type="button" variant="outline" onClick={() => setRetry((value) => value + 1)}>Try again</Button>
          </div>
        ) : null}
      </main>
    );
  }

  return (
    <RetainedGuestWorkContext.Provider value={{ offer: retainedGuestWork ? { summary: retainedGuestWork, busy: guestImportBusy, notice: guestNotice, dismiss: () => void dismissRetainedGuestWork(), add: () => void importRetainedGuestWork() } : null, inline: showInlineGuestOffer, review: () => {
      setShowGuestOffer(false);
      setShowInlineGuestOffer(true);
      requestAnimationFrame(() => document.getElementById('retained-guest-work-title')?.focus());
    } }}>
      <BrowserStorageAlerts canUseProjectFiles={canUseProjectFiles} />
      <ProjectFilesAvailableContext.Provider value={canUseProjectFiles}>{children}</ProjectFilesAvailableContext.Provider>
      {retainedGuestWork && showGuestOffer ? (
        <aside
          data-retained-guest-work
          className="fixed inset-x-4 bottom-20 z-[85] mx-auto flex max-w-3xl flex-col gap-3 rounded-xl border border-[var(--cf-border-strong)] bg-[var(--cf-surface)] p-4 text-[var(--cf-text)] shadow-2xl sm:flex-row sm:items-center sm:justify-between"
        >
          <RetainedGuestOffer summary={retainedGuestWork} busy={guestImportBusy} notice={guestNotice} dismiss={() => void dismissRetainedGuestWork()} add={() => void importRetainedGuestWork()} />
        </aside>
      ) : null}
      {issue ? (
        <aside
          role="alert"
          data-account-workspace-issue={issue.kind}
          className="fixed inset-x-4 bottom-4 z-[90] mx-auto flex max-w-3xl flex-col gap-3 rounded-xl border border-[var(--cf-border-strong)] bg-[var(--cf-surface)] p-4 text-[var(--cf-text)] shadow-2xl sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="font-semibold">{issue.title}</p>
            <p className="mt-1 text-sm leading-5 text-[var(--cf-text-muted)]">{issue.message}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button type="button" variant="outline" onClick={() => setIsIssueDialogOpen(true)}>Review</Button>
            <Button type="button" onClick={reloadSavedWorkspace}>Reload saved copy</Button>
          </div>
        </aside>
      ) : null}
      <AlertDialog open={isIssueDialogOpen} onOpenChange={setIsIssueDialogOpen}>
        <AlertDialogContent className="border-[var(--cf-border-strong)] bg-[var(--cf-surface)] text-[var(--cf-text)]">
          <AlertDialogHeader>
            <AlertDialogTitle>{issue?.title ?? 'Workspace changed in another tab'}</AlertDialogTitle>
            <AlertDialogDescription className="leading-6 text-[var(--cf-text-muted)]">
              {issue?.message} Reloading discards unsaved changes in this tab. CardForge will not reload automatically.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep this tab open</AlertDialogCancel>
            <AlertDialogAction onClick={reloadSavedWorkspace}>Reload saved copy</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </RetainedGuestWorkContext.Provider>
  );
}
