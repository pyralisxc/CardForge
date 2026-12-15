"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, File, Folder, HardDrive, Loader2, Search, Users } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { readApiError } from '@/infrastructure/http/clientResponses';

import type { GoogleDriveBrowseItem, GoogleDriveBrowsePage } from '../model/googleDriveProject';
import type { GoogleDrivePickerItem, GoogleDrivePickerRequest } from '../client/googleDrivePicker';

type Place = { parent: string; name: string };

const TOP_PLACES: Array<Place & { icon: typeof HardDrive }> = [
  { parent: 'root', name: 'My Drive', icon: HardDrive },
  { parent: 'shared', name: 'Shared with me', icon: Users },
  { parent: 'drives', name: 'Shared drives', icon: HardDrive },
];

const loadPage = async ({ parent, cursor, mimeTypes, search, accountId }: { parent: string; cursor: string | null; mimeTypes: readonly string[]; search: string; accountId?: string | null }) => {
  const params = new URLSearchParams({ parent });
  if (accountId) params.set('account', accountId);
  if (cursor) params.set('cursor', cursor);
  if (search) params.set('search', search);
  for (const mimeType of mimeTypes) params.append('mime', mimeType);
  const response = await fetch(`/api/project-sources/google-drive/browse?${params.toString()}`, { cache: 'no-store' });
  if (!response.ok) throw await readApiError(response, 'CardForge could not read that part of Google Drive.');
  return await response.json() as GoogleDriveBrowsePage;
};

const toPickerItem = (item: Pick<GoogleDriveBrowseItem, 'id' | 'name' | 'mimeType' | 'resourceKey'>): GoogleDrivePickerItem => ({
  id: item.id, name: item.name, mimeType: item.mimeType, resourceKey: item.resourceKey,
});

/**
 * CardForge's own Drive browser, used when the link has full Drive access. It
 * pages through My Drive, Shared with me and shared drives, and the server only
 * returns folders plus the file types the caller asked for.
 */
export function GoogleDriveBrowserDialog({
  request,
  onDone,
}: {
  request: GoogleDrivePickerRequest;
  onDone: (items: GoogleDrivePickerItem[] | null) => void;
}) {
  const wantsFolder = Boolean(request.selectFolders);
  const fileMimeTypes = useMemo(() => (request.mimeTypes ?? []).filter((mimeType) => mimeType !== 'application/vnd.google-apps.folder'), [request.mimeTypes]);
  const [open, setOpen] = useState(true);
  const [trail, setTrail] = useState<Place[]>(() => request.initialFolderId
    ? [{ parent: request.initialFolderId, name: 'Project folder' }]
    : [{ parent: 'root', name: 'My Drive' }]);
  const [items, setItems] = useState<GoogleDriveBrowseItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Map<string, GoogleDriveBrowseItem>>(new Map());
  const generation = useRef(0);
  const current = trail[trail.length - 1]!;

  const fetchPage = useCallback(async (append: string | null) => {
    const ticket = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const page = await loadPage({ parent: current.parent, cursor: append, mimeTypes: fileMimeTypes, search, accountId: request.accountId });
      if (ticket !== generation.current) return;
      setItems((previous) => append ? [...previous, ...page.items] : page.items);
      setCursor(page.nextCursor);
    } catch (caught) {
      if (ticket === generation.current) setError(caught instanceof Error ? caught.message : 'CardForge could not read Google Drive.');
    } finally {
      if (ticket === generation.current) setLoading(false);
    }
  }, [current.parent, fileMimeTypes, search, request.accountId]);

  useEffect(() => { void fetchPage(null); }, [fetchPage]);

  const finish = (result: GoogleDrivePickerItem[] | null) => {
    setOpen(false);
    onDone(result);
  };

  const enter = (item: GoogleDriveBrowseItem) => {
    setSearch('');
    setSearchDraft('');
    setTrail((previous) => [...previous, { parent: item.kind === 'drive' ? `drive:${item.id}` : item.id, name: item.name }]);
  };

  const toggle = (item: GoogleDriveBrowseItem) => {
    setSelected((previous) => {
      const next = new Map(request.multiselect ? previous : []);
      if (previous.has(item.id)) next.delete(item.id);
      else next.set(item.id, item);
      return next;
    });
  };

  const currentIsRealFolder = !search && !['root', 'shared', 'drives'].includes(current.parent);
  const currentFolderId = current.parent.startsWith('drive:') ? current.parent.slice('drive:'.length) : current.parent;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) finish(null); }}>
      <DialogContent className="max-w-2xl gap-3">
        <DialogHeader>
          <DialogTitle>{request.title}</DialogTitle>
          <DialogDescription>
            {wantsFolder ? 'Open a folder, then choose it.' : 'CardForge only lists folders and the kinds of files this step can use.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {TOP_PLACES.map((place) => (
            <Button key={place.parent} type="button" size="sm" variant={trail[0]?.parent === place.parent && !search ? 'default' : 'outline'}
              onClick={() => { setSearch(''); setSearchDraft(''); setTrail([{ parent: place.parent, name: place.name }]); }}>
              <place.icon className="mr-2 h-4 w-4" aria-hidden="true" />{place.name}
            </Button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); setSearch(searchDraft.trim()); }}>
          <Input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search Drive by name" aria-label="Search Drive by name" maxLength={80} />
          <Button type="submit" size="sm" variant="outline"><Search className="mr-2 h-4 w-4" aria-hidden="true" />Search</Button>
        </form>
        <nav aria-label="Drive location" className="flex flex-wrap items-center gap-1 text-sm text-[var(--cf-text-muted)]">
          {search ? <span>Results for “{search}”</span> : trail.map((place, index) => (
            <span key={`${place.parent}-${index}`} className="flex items-center gap-1">
              {index > 0 ? <ChevronRight className="h-3 w-3" aria-hidden="true" /> : null}
              {index === trail.length - 1 ? <span className="font-semibold text-[var(--cf-text-strong)]">{place.name}</span>
                : <button type="button" className="underline" onClick={() => setTrail((previous) => previous.slice(0, index + 1))}>{place.name}</button>}
            </span>
          ))}
        </nav>
        <div className="max-h-[50vh] min-h-48 overflow-y-auto border border-[var(--cf-border-subtle)]" aria-busy={loading}>
          {error ? <p role="alert" className="p-3 text-sm text-[var(--cf-warning)]">{error}</p> : null}
          {!error && !loading && items.length === 0 ? <p className="p-3 text-sm text-[var(--cf-text-muted)]">Nothing here CardForge can use.</p> : null}
          <ul>
            {items.map((item) => {
              const isContainer = item.kind === 'folder' || item.kind === 'drive';
              const isSelected = selected.has(item.id);
              const selectable = wantsFolder ? item.kind === 'folder' : item.kind === 'file';
              return (
                <li key={item.id} className={`flex items-center gap-2 border-b border-[var(--cf-border-subtle)] px-3 py-2 last:border-b-0 ${isSelected ? 'bg-[var(--cf-surface-raised)]' : ''}`}>
                  {isContainer ? <Folder className="h-4 w-4 shrink-0" aria-hidden="true" /> : <File className="h-4 w-4 shrink-0" aria-hidden="true" />}
                  {isContainer ? (
                    <button type="button" className="min-w-0 flex-1 truncate text-left text-sm hover:underline" onClick={() => enter(item)}>{item.name}</button>
                  ) : (
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
                      <input type={request.multiselect ? 'checkbox' : 'radio'} name="drive-browser-file" checked={isSelected} onChange={() => toggle(item)} />
                      <span className="truncate">{item.name}</span>
                    </label>
                  )}
                  {wantsFolder && selectable ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => finish([toPickerItem(item)])}>Choose</Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {loading ? <p className="flex items-center gap-2 p-3 text-sm text-[var(--cf-text-muted)]"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Loading…</p> : null}
          {cursor && !loading ? <div className="p-2"><Button type="button" size="sm" variant="ghost" onClick={() => void fetchPage(cursor)}>Show more</Button></div> : null}
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => finish(null)}>Cancel</Button>
          {wantsFolder ? (
            <Button type="button" disabled={!currentIsRealFolder}
              onClick={() => finish([{ id: currentFolderId, name: current.name, mimeType: 'application/vnd.google-apps.folder', resourceKey: null }])}>
              Choose “{current.name}”
            </Button>
          ) : (
            <Button type="button" disabled={selected.size === 0} onClick={() => finish([...selected.values()].map(toPickerItem))}>
              {selected.size > 1 ? `Add ${selected.size} files` : 'Add file'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
