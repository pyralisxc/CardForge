import type { ReactNode } from 'react';

import { adoptGuestWorkspaceForAccount } from '../persistence/guestWorkspaceAdoption';
import {
  BROWSER_WORKSPACE_REMOTE_CHANGE_EVENT,
  getProjectPersistenceScope,
  type ProjectPersistenceScope,
} from '../persistence/projectPersistenceScope';
import { BROWSER_WORKSPACE_CONFLICT_EVENT } from '../persistence/indexedDbStorage';
import { hydrateProjectWorkspaceForScope } from '../store/workspaceStore';

interface AccountProjectWorkspaceBootstrapDependencies {
  adopt: typeof adoptGuestWorkspaceForAccount;
  hydrate: typeof hydrateProjectWorkspaceForScope;
  cleanup?: (signal?: AbortSignal) => Promise<void>;
}

export interface AccountProjectWorkspaceIssue {
  kind: 'conflict' | 'remote-change';
  evidenceKey?: string;
  title: string;
  message: string;
}

export interface AccountProjectWorkspaceBoundaryProps {
  children: ReactNode;
  persistenceScope: ProjectPersistenceScope;
  canUseProjectFiles: boolean;
  /** What shows while the saved workspace is restored; the page passes the
   * same opening frame the route fallback and the Desk arrival use. */
  loadingFallback?: ReactNode;
}

export const prepareAccountProjectWorkspace = async (
  persistenceScope: ProjectPersistenceScope,
  dependencies: AccountProjectWorkspaceBootstrapDependencies = {
    adopt: adoptGuestWorkspaceForAccount,
    hydrate: hydrateProjectWorkspaceForScope,
    cleanup: async (signal) => {
      const { cleanCurrentWorkspaceCompletedDeletions } = await import('./projectWorkspaceDocument');
      await cleanCurrentWorkspaceCompletedDeletions(signal);
    },
  },
  signal?: AbortSignal,
): Promise<{ adoptedGuestWork: boolean }> => {
  signal?.throwIfAborted();
  const adoptedGuestWork = await dependencies.adopt(persistenceScope, signal);
  signal?.throwIfAborted();
  await dependencies.hydrate(persistenceScope, signal);
  signal?.throwIfAborted();
  // Complete exact-evidence recovery and durable CAS save before any editor
  // children can mount. Failures keep the original recoverable and gate Ready.
  await dependencies.cleanup?.(signal);
  signal?.throwIfAborted();
  return { adoptedGuestWork };
};

const getWorkspaceIssue = (eventName: string): AccountProjectWorkspaceIssue => eventName === BROWSER_WORKSPACE_CONFLICT_EVENT
  ? {
      kind: 'conflict',
      title: 'This workspace was not saved',
      message: 'Another tab saved a newer copy first. Keep this tab open if it contains work you need, then export or save that work somewhere else before loading the newer browser copy.',
    }
  : {
      kind: 'remote-change',
      title: 'A newer workspace is available',
      message: 'Another tab saved this account workspace. Reload to use that copy, or keep this tab open and export any work you need before reloading.',
    };

export const subscribeToAccountProjectWorkspaceIssues = (
  listener: (issue: AccountProjectWorkspaceIssue) => void,
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> | null = typeof window === 'undefined' ? null : window,
): (() => void) => {
  if (!target) return () => undefined;
  const report = (event: Event) => {
    const detail = (event as CustomEvent).detail;
    const namespace = `project-workspace:${getProjectPersistenceScope()}`;
    if (detail?.namespace && detail.namespace !== namespace) return;
    const issue = getWorkspaceIssue(event.type);
    listener({ ...issue, evidenceKey: JSON.stringify([namespace, issue.kind,
      detail?.expectedRevision ?? null, detail?.actualRevision ?? detail?.revision ?? null]) });
  };
  const onConflict = report;
  const onRemoteChange = report;
  target.addEventListener(BROWSER_WORKSPACE_CONFLICT_EVENT, onConflict);
  target.addEventListener(BROWSER_WORKSPACE_REMOTE_CHANGE_EVENT, onRemoteChange);
  return () => {
    target.removeEventListener(BROWSER_WORKSPACE_CONFLICT_EVENT, onConflict);
    target.removeEventListener(BROWSER_WORKSPACE_REMOTE_CHANGE_EVENT, onRemoteChange);
  };
};
