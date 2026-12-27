"use client";

import { useState } from 'react';
import { MoreHorizontal, Tag } from 'lucide-react';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';

import type { SavedView } from '../model/savedViews';
import styles from './UnifiedAccountLibrary.module.css';

/**
 * Saved views listed under My work, like Gmail labels. Opening one filters My
 * work; nothing moves, and a Set can show under more than one view.
 */
export function LibrarySavedViews({
  views, activeViewId, tags, unavailable, limitReached, disabled, onOpen, onRename, onRemove, onTagView,
}: {
  views: readonly SavedView[];
  activeViewId: string | null;
  tags: readonly string[];
  unavailable: boolean;
  limitReached: boolean;
  disabled: boolean;
  onOpen: (view: SavedView) => void;
  onRename: (id: string, name: string) => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
  onTagView: (tag: string) => Promise<boolean>;
}) {
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const tagsWithoutView = tags.filter((tag) => !views.some((view) => view.tags.length === 1 && view.tags[0] === tag && !view.query));
  if (!views.length && !tagsWithoutView.length && !unavailable && !limitReached && !failed) return null;
  const run = async (action: Promise<boolean>, message: string) => { setFailed((await action) ? null : message); };

  return <div className={styles.savedViews} aria-label="Saved views">
    {unavailable ? <p className={styles.savedViewsNote}>Saved views are unavailable right now.</p> : null}
    {limitReached ? <p className={styles.savedViewsNote}>Some views from this browser didn&apos;t fit in your account. They are still here; delete a view to make room.</p> : null}
    {views.map((view) => renaming?.id === view.id ? <form key={view.id} className={styles.savedViewRename} onSubmit={(event) => {
      event.preventDefault();
      const next = renaming.name.trim();
      if (!next) return;
      void run(onRename(view.id, next), 'That name is already used.').then(() => setRenaming(null));
    }}>
      <input aria-label={`New name for ${view.name}`} value={renaming.name} autoFocus onChange={(event) => setRenaming({ id: view.id, name: event.target.value })} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setRenaming(null); } }} />
    </form> : <div key={view.id} className={styles.savedViewRow}>
      <button type="button" disabled={disabled} aria-current={activeViewId === view.id ? 'true' : undefined} onClick={() => onOpen(view)}>
        <Tag aria-hidden="true" size={12} /><span>{view.name}</span>
      </button>
      <DropdownMenu><DropdownMenuTrigger asChild><button type="button" disabled={disabled} className={styles.savedViewMenu} aria-label={`Actions for view ${view.name}`}><MoreHorizontal aria-hidden="true" size={14} /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setRenaming({ id: view.id, name: view.name })}>Rename view</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive" onSelect={() => { void run(onRemove(view.id), 'That view could not be deleted. Try again.'); }}>Delete view</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>)}
    {tagsWithoutView.length ? <label className={styles.savedViewFromTag}>
      <span className="sr-only">Show a tag as a view</span>
      <select disabled={disabled} value="" onChange={(event) => { const tag = event.target.value; if (tag) void run(onTagView(tag), 'That view could not be saved. Try again.'); }}>
        <option value="">Show a tag as a view…</option>
        {tagsWithoutView.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
      </select>
    </label> : null}
    {failed ? <p role="alert" className={styles.savedViewsNote}>{failed}</p> : null}
  </div>;
}
