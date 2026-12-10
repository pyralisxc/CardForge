import { getCardTitle } from '@/domain/cards';
import { describeAgentBoundaryFailure, type BoundaryFailureKind } from '@/shared/boundaryFailure';
import type { ProjectDocumentV1 } from '@/features/project/server';
import type { PersonalLibraryItem, PersonalLibraryRole } from '@/features/personal-library/server';
import type { StudioDocumentSummary } from '../model';
import type {
  StudioCreationLibraryItem,
  StudioCreationLibraryKind,
} from './studioCreationLibrary';

export const LIBRARY_FIND_KINDS = ['any', 'set', 'card', 'template', 'asset', 'project'] as const;
export type LibraryFindKind = typeof LIBRARY_FIND_KINDS[number];
export const LIBRARY_FIND_SOURCES = ['any', 'account', 'drive', 'catalog'] as const;
export type LibraryFindSource = typeof LIBRARY_FIND_SOURCES[number];
export type LibraryItemSource = Exclude<LibraryFindSource, 'any'>;
export type LibraryItemKind = Exclude<LibraryFindKind, 'any'>;

export interface LibraryFindItem {
  id: string;
  kind: LibraryItemKind;
  name: string;
  source: LibraryItemSource;
  role: string | null;
  /** Id to give open_work. Null when the item cannot be opened as work. */
  workId: string | null;
  /** The Set (for a card) or project (for a Set/card/Template) this item sits in. */
  parentId: string | null;
  modifiedAt: string | null;
  detail: string | null;
  revision: LibraryItemRevision | null;
}

export interface LibraryItemRevision {
  documentRevision?: number;
  provider?: string;
  providerRevision?: string;
  projectRevision?: string | null;
}

export type LibrarySourceStatus =
  | 'searched'
  | 'not_connected'
  | 'unavailable'
  | 'authentication_required'
  | 'not_permitted'
  | 'not_searched';

export interface LibrarySourceReport {
  source: LibraryItemSource;
  status: LibrarySourceStatus;
  scope: string;
  count: number;
  nextAction: string | null;
}

export const SOURCE_SCOPES: Record<LibraryItemSource, string> = {
  account: 'AI working copies saved to your CardForge account (temporary; they expire).',
  drive: 'Projects and artwork in the connected Google Drive folder.',
  catalog: 'The shared CardForge catalog of Templates, styles, fonts, textures, dividers, icons and images.',
};

export const LIBRARY_VISIBILITY_NOTE = 'Search only sees connected storage (Google Drive), AI working copies and the shared CardForge catalog. Sets that exist only in this browser or a local folder cannot be found from here.';

export const copyWorkId = (documentId: string) => `copy:${documentId}`;
export const driveWorkId = (fileId: string) => `drive:${fileId}`;

export type ParsedWorkId =
  | { source: 'account'; documentId: string }
  | { source: 'drive'; fileId: string };

export const parseWorkId = (id: string): ParsedWorkId | null => {
  if (id.startsWith('copy:') && id.length > 5) return { source: 'account', documentId: id.slice(5) };
  if (id.startsWith('drive:') && id.length > 6) return { source: 'drive', fileId: id.slice(6) };
  return null;
};

const matches = (query: string | null, ...fields: Array<string | null | undefined>): boolean => (
  !query || fields.some((field) => field?.toLowerCase().includes(query))
);

export const normalizeQuery = (query?: string): string | null => query?.trim().toLowerCase() || null;

export const workingCopyItems = (
  documents: readonly StudioDocumentSummary[],
  query: string | null,
): LibraryFindItem[] => documents
  .filter((document) => matches(query, document.title))
  .map((document) => ({
    id: copyWorkId(document.id),
    kind: 'project' as const,
    name: document.title,
    source: 'account' as const,
    role: null,
    workId: copyWorkId(document.id),
    parentId: null,
    modifiedAt: document.updatedAt,
    detail: `AI working copy, expires ${document.expiresAt}.`,
    revision: { documentRevision: document.revision },
  }));

interface DriveProjectLike {
  provider: string;
  fileId: string;
  name: string;
  providerRevision: string;
  projectRevision: string | null;
  modifiedAt: string;
}

export const driveProjectItems = (
  projects: readonly DriveProjectLike[],
  query: string | null,
): LibraryFindItem[] => projects
  .filter((project) => matches(query, project.name))
  .map((project) => ({
    id: driveWorkId(project.fileId),
    kind: 'project' as const,
    name: project.name,
    source: 'drive' as const,
    role: null,
    workId: driveWorkId(project.fileId),
    parentId: null,
    modifiedAt: project.modifiedAt,
    detail: 'Saved CardForge project in connected Google Drive.',
    revision: {
      provider: project.provider,
      providerRevision: project.providerRevision,
      projectRevision: project.projectRevision,
    },
  }));

export const personalAssetItems = (
  items: readonly PersonalLibraryItem[],
  query: string | null,
  role: PersonalLibraryRole | undefined,
): LibraryFindItem[] => items
  .filter((item) => !role || item.role === role)
  .filter((item) => matches(query, item.displayName))
  .map((item) => ({
    id: `asset:${item.id}`,
    kind: 'asset' as const,
    name: item.displayName,
    source: 'drive' as const,
    role: item.role,
    workId: null,
    parentId: null,
    modifiedAt: item.providerModifiedAt,
    detail: `Authorized ${item.role} in connected Google Drive. Metadata only; bytes are attached by a later explicit action.`,
    revision: { provider: item.provider, providerRevision: item.providerRevision },
  }));

const CATALOG_ROLE: Partial<Record<StudioCreationLibraryKind, PersonalLibraryRole>> = {
  texture: 'texture',
  divider: 'divider',
  icon: 'icon',
  font: 'font',
  image: 'artwork',
  'frame-kit': 'frame',
};

export const catalogItemMatchesRole = (
  item: StudioCreationLibraryItem,
  role: PersonalLibraryRole | undefined,
): boolean => !role || CATALOG_ROLE[item.kind] === role;

export const catalogItems = (
  items: readonly StudioCreationLibraryItem[],
): LibraryFindItem[] => items.map((item) => ({
  id: `catalog:${item.kind}:${item.id}`,
  kind: item.kind === 'template' ? 'template' as const : 'asset' as const,
  name: item.name,
  source: 'catalog' as const,
  role: CATALOG_ROLE[item.kind] ?? null,
  workId: null,
  parentId: null,
  modifiedAt: null,
  detail: [item.kind, item.category, item.description].filter(Boolean).join(' · ') || null,
  revision: null,
}));

/** Sets, Templates and cards inside one opened project document. */
export const projectContentItems = ({
  document,
  workId,
  source,
  modifiedAt,
  query,
  kind,
}: {
  document: ProjectDocumentV1;
  workId: string;
  source: LibraryItemSource;
  modifiedAt: string | null;
  query: string | null;
  kind: LibraryFindKind;
}): LibraryFindItem[] => {
  const want = (candidate: LibraryItemKind) => kind === 'any' || kind === candidate;
  const items: LibraryFindItem[] = [];
  const setNames = new Map(document.cardSets.map((set) => [set.id, set.name]));
  if (want('set')) {
    for (const set of document.cardSets) {
      if (!matches(query, set.name, set.plan?.context)) continue;
      const cards = document.storedCards.filter((card) => card.setId === set.id).length;
      items.push({
        id: `set:${workId}:${set.id}`, kind: 'set', name: set.name, source, role: null,
        workId, parentId: workId, modifiedAt, detail: `${cards} card${cards === 1 ? '' : 's'}`, revision: null,
      });
    }
  }
  if (want('template')) {
    for (const template of document.userTemplates) {
      if (!matches(query, template.name)) continue;
      items.push({
        id: `template:${workId}:${template.id}`, kind: 'template', name: template.name, source, role: null,
        workId, parentId: workId, modifiedAt, detail: null, revision: null,
      });
    }
  }
  if (want('card')) {
    document.storedCards.forEach((card, index) => {
      const title = getCardTitle(card, index);
      const searchable = Object.values(card.data).filter((value): value is string => typeof value === 'string');
      if (!matches(query, title, ...searchable)) return;
      const setName = card.setId ? setNames.get(card.setId) ?? card.setName : card.setName;
      items.push({
        id: `card:${workId}:${card.uniqueId}`, kind: 'card', name: title, source, role: null,
        workId, parentId: card.setId ?? workId, modifiedAt: card.updatedAt ?? modifiedAt,
        detail: setName ? `In Set “${setName}”` : null, revision: null,
      });
    });
  }
  return items;
};

export const sortLibraryItems = (items: LibraryFindItem[]): LibraryFindItem[] => (
  [...items].sort((left, right) => (
    (right.modifiedAt ?? '').localeCompare(left.modifiedAt ?? '') || left.name.localeCompare(right.name)
  ))
);

const STATUS_BY_KIND: Partial<Record<BoundaryFailureKind, LibrarySourceStatus>> = {
  authentication: 'authentication_required',
  authorization: 'not_permitted',
};

/** Never lets a failed source look like an empty one. */
export const failedSourceReport = (source: LibraryItemSource, error: unknown): LibrarySourceReport => {
  const failure = describeAgentBoundaryFailure(error);
  return {
    source,
    status: STATUS_BY_KIND[failure.kind] ?? 'unavailable',
    scope: SOURCE_SCOPES[source],
    count: 0,
    nextAction: failure.nextAction
      ?? (failure.retryable ? 'This source could not be reached. Try again shortly.' : 'This source could not be searched right now.'),
  };
};

export const searchedSourceReport = (source: LibraryItemSource, count: number): LibrarySourceReport => ({
  source,
  status: 'searched',
  scope: SOURCE_SCOPES[source],
  count,
  nextAction: null,
});

export const notConnectedDriveReport = (configured: boolean): LibrarySourceReport => ({
  source: 'drive',
  status: 'not_connected',
  scope: SOURCE_SCOPES.drive,
  count: 0,
  nextAction: configured
    ? 'Connect Google Drive in Library > Locations, then search again.'
    : 'Google Drive storage is not configured for this CardForge deployment yet.',
});
