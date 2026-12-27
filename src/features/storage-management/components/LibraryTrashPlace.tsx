"use client";

import type { ReactNode } from 'react';

/**
 * Trash lists only what can really be restored: shared Pipeline work and AI
 * drafts. Sets on this device are deleted for good when trashed, as the Trash
 * dialog says, so they never appear here.
 */
export function LibraryTrashPlace({ isSignedIn, sharedTrash, drafts }: { isSignedIn: boolean; sharedTrash: ReactNode; drafts: ReactNode }) {
  return <section className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4" aria-labelledby="library-trash-heading">
    <div>
      <h2 id="library-trash-heading" className="font-serif text-xl text-[var(--cf-text-strong)]">Trash</h2>
      <p className="mt-1 text-sm text-[var(--cf-text-muted)]">Things you can still restore. Sets saved on this device are deleted for good when you trash them, so they don&apos;t show here.</p>
    </div>
    {isSignedIn ? <>{sharedTrash}{drafts}</> : <p className="text-sm text-[var(--cf-text-muted)]">Sign in to see shared work and AI drafts you can restore.</p>}
  </section>;
}
