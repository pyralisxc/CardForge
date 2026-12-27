import type { StoredDisplayCard } from '@/domain/cards';
import type { ActionDescriptor, EnvironmentDetailRecord } from '@/features/app-shell/client/environment';
import {
  getAccountLibraryActionSources,
  getAccountLibraryEnvironmentActions,
  type AccountLibraryItem,
  type AccountLibrarySource,
} from '@/features/storage-management/client';

export const getDeskSelectionLabel = (items: readonly Pick<AccountLibraryItem, 'kind'>[]): string => {
  const names: Record<AccountLibraryItem['kind'], [string, string]> = {
    set: ['Set', 'Sets'], template: ['Template', 'Templates'], asset: ['asset', 'assets'],
    'working-draft': ['draft', 'drafts'], campaign: ['Campaign', 'Campaigns'],
    'published-resource': ['published resource', 'published resources'],
  };
  const kind = items[0]?.kind;
  if (!kind || !items.every((item) => item.kind === kind)) return `${items.length} items`;
  return items.length === 1 ? names[kind][0] : `${items.length} ${names[kind][1]}`;
};

type LegacyDeskSourceFilter = 'connected' | 'temporary';

export const getDeskToolCard = (
  setCards: readonly StoredDisplayCard[],
  focusedArtifactId: string | null,
  selectedCardIds: readonly string[],
  requestedCardId?: string,
): StoredDisplayCard | undefined => (
  setCards.find((card) => card.uniqueId === requestedCardId)
  ?? setCards.find((card) => card.uniqueId === focusedArtifactId)
  ?? setCards.find((card) => selectedCardIds.includes(card.uniqueId))
  ?? setCards[0]
);
export type DeskSourceFilter = 'all' | AccountLibrarySource | LegacyDeskSourceFilter;
export type DeskWorkKeyboardIntent = 'open' | 'select' | 'select-additive' | 'none';
export const DESK_METADATA_SEPARATOR = ' · ';

export const joinDeskMetadata = (parts: readonly string[]): string => parts.join(DESK_METADATA_SEPARATOR);

export const getDeskWorkKeyboardIntent = (
  key: string,
  additiveModifier: boolean,
): DeskWorkKeyboardIntent => {
  if (key === 'Enter') return 'open';
  if (key === ' ') return additiveModifier ? 'select-additive' : 'select';
  return 'none';
};

export interface DeskAccountStatus {
  label: string;
  value: string;
  detail: string;
  href: string;
  action: string;
}

// Values stay unchanged so existing browser-local Desk layouts migrate without loss.
// These persisted keys predate the Desk noun cut. Keep the strings as narrow
// compatibility reads so existing browser work retains its pins and tab order.
export const DESK_ORDER_KEY = 'home-desk-order';
export const visibleWorkKinds = new Set<AccountLibraryItem['kind']>(['set', 'working-draft', 'campaign', 'published-resource']);
export interface DeskSourceFacet {
  id: AccountLibrarySource;
  label: string;
  count: number;
}

export interface DeskOrganizationFacet {
  id: string;
  label: string;
  count: number;
}

export const getDeskSourceFacets = (items: readonly AccountLibraryItem[]): DeskSourceFacet[] => {
  const facets = new Map<AccountLibrarySource, DeskSourceFacet>();
  items.forEach((item) => {
    const seenSources = new Set<AccountLibrarySource>();
    item.locations.forEach((location) => {
      if (seenSources.has(location.source)) return;
      seenSources.add(location.source);
      const current = facets.get(location.source);
      facets.set(location.source, {
        id: location.source,
        label: current?.label ?? location.label,
        count: (current?.count ?? 0) + 1,
      });
    });
  });
  return [...facets.values()];
};

const organizationFacets = (values: readonly string[]): DeskOrganizationFacet[] => {
  const counts = new Map<string, DeskOrganizationFacet>();
  values.forEach((value) => {
    const current = counts.get(value);
    counts.set(value, { id: value, label: value, count: (current?.count ?? 0) + 1 });
  });
  return [...counts.values()].toSorted((left, right) => left.label.localeCompare(right.label));
};

export const getDeskTypeFacets = (items: readonly AccountLibraryItem[]): DeskOrganizationFacet[] => organizationFacets(
  items.flatMap((item) => item.organization.type ? [item.organization.type] : []),
);

export const getDeskTagFacets = (items: readonly AccountLibraryItem[]): DeskOrganizationFacet[] => organizationFacets(
  items.flatMap((item) => item.organization.tags),
);

export const normalizeDeskOrder = (
  availableIds: string[],
  storedOrder: string[],
): string[] => {
  const available = new Set(availableIds);
  const admitted = storedOrder.filter((id, index) => available.has(id) && storedOrder.indexOf(id) === index);
  const admittedSet = new Set(admitted);
  return [...admitted, ...availableIds.filter((id) => !admittedSet.has(id))];
};

/**
 * Persisted Desk order is a durable account preference, not a discovery
 * result. Keep identities that are temporarily absent while a provider is
 * loading or unavailable; the visible projection still uses normalizeDeskOrder.
 */
export const preserveDeskOrder = (
  availableIds: string[],
  storedOrder: string[],
): string[] => {
  const stored = storedOrder.filter((id, index) => Boolean(id) && storedOrder.indexOf(id) === index);
  const known = new Set(stored);
  return [...stored, ...availableIds.filter((id) => !known.has(id))];
};

export const workSource = (item: AccountLibraryItem): AccountLibrarySource => (
  item.locations[0]?.source ?? 'device'
);

export const workSourceLabel = (item: AccountLibraryItem): string => (
  item.locations.map((location) => location.label).join(' + ') || 'Unknown source'
);

export interface DeskWorkPresentationMeta {
  summary: string;
  organization: string | null;
}

/**
 * Desk preview chrome is intentionally compact: title is rendered separately,
 * then one useful work/source summary, then optional creator organization.
 * Device-only work does not need a redundant "This device" line when its
 * existing details already explain the local state.
 */
export const getDeskWorkPresentationMeta = (item: AccountLibraryItem): DeskWorkPresentationMeta => {
  const detailParts = item.details.map((part) => part.trim()).filter(Boolean);
  const sources = new Set(item.locations.map((location) => location.source));
  const ordinaryDeviceOnly = sources.size === 1 && sources.has('device');
  const source = workSourceLabel(item);
  const summaryParts = [...detailParts];
  if (!ordinaryDeviceOnly || summaryParts.length === 0) {
    const normalized = new Set(summaryParts.map((part) => part.toLocaleLowerCase()));
    if (!normalized.has(source.toLocaleLowerCase())) summaryParts.push(source);
  }
  const organizationParts = [
    item.organization.type,
    ...item.organization.tags,
  ].filter((value): value is string => Boolean(value?.trim()));

  return {
    summary: joinDeskMetadata(summaryParts) || source,
    organization: organizationParts.length ? joinDeskMetadata(organizationParts) : null,
  };
};

export { getCardTitle } from '@/domain/cards';

export const workDetailRecord = (item: AccountLibraryItem): EnvironmentDetailRecord => ({
  id: item.id,
  kind: item.kind,
  eyebrow: 'Work',
  title: item.name,
  summary: joinDeskMetadata(item.details) || 'Ready to continue.',
  status: item.locations.some((location) => location.status === 'needs-permission')
    ? 'Permission required'
    : item.kind === 'working-draft'
      ? 'Temporary work'
      : item.references.localFolderWorkId ? 'Saved file · not loaded' : 'Available',
  tone: item.locations.some((location) => location.status === 'needs-permission') || item.kind === 'working-draft'
    ? 'warning'
    : item.references.localFolderWorkId ? 'neutral' : 'success',
  actionSources: getAccountLibraryActionSources(item),
  meta: [
    ['Source', workSourceLabel(item)],
    ['Contents', joinDeskMetadata(item.details) || 'No content summary'],
    ...(item.revision ? [['Revision', item.revision] as const] : []),
    ...(item.expiresAt ? [['Expires', new Date(item.expiresAt).toLocaleString()] as const] : []),
  ],
});

export const zoneAction = (
  id: ActionDescriptor['id'],
  label: string,
  result: ActionDescriptor['result'] = 'navigation',
): ActionDescriptor => ({
  id,
  label,
  ownerFeature: id === 'desk.create-set' ? 'card-generator' : 'project',
  supportedObjectKinds: [],
  supportedSources: [],
  revisionPolicy: 'none',
  requiredPermission: 'guest',
  scope: 'zone',
  hierarchy: 'primary',
  availability: { kind: 'available' },
  commitment: 'none',
  automation: { kind: 'human-only', owner: 'cardforge' },
  result,
});

/** Desk menus show the one shared list of Set actions, plus the Owner's Desk review tool. */
export const getWorkActions = (
  item: AccountLibraryItem,
  canDelete: boolean,
  canContribute = false,
  canUseProjectFiles = false,
  isOwner = false,
): ActionDescriptor[] => {
  const shared = getAccountLibraryEnvironmentActions(item, { place: 'desk', canUseProjectFiles, canContribute, manageLocationResult: 'tool-opened' })
    .map((action): ActionDescriptor => (action.id === 'library.delete-copy' && !canDelete
      ? { ...action, availability: { kind: 'disabled', reason: 'This Set cannot be deleted right now.' } }
      : action));
  // The Desk has always offered Save & move on every tile; the Library offers it for Sets only.
  if (!shared.some((action) => action.id === 'library.save-move')) {
    const openIndex = shared.findIndex((action) => action.id === 'library.open' || action.id === 'library.continue');
    const saveMove: ActionDescriptor = {
      id: 'library.save-move', label: 'Save & move', ownerFeature: 'storage-management',
      supportedObjectKinds: [item.kind], supportedSources: getAccountLibraryActionSources(item).map((source) => source.source),
      revisionPolicy: 'none', requiredPermission: 'member', scope: 'object', hierarchy: 'supporting',
      availability: canUseProjectFiles ? { kind: 'available' } : { kind: 'disabled', reason: 'Portable Set files are temporarily unavailable for this account.' },
      commitment: 'none', automation: { kind: 'human-only', owner: 'cardforge' }, result: 'tool-opened',
    };
    shared.splice(openIndex + 1, 0, saveMove);
  }
  if (!isOwner || !item.references.pipelineLineageId) return shared;
  const reviewManage: ActionDescriptor = {
    id: 'desk.review-manage', label: 'Review & manage', ownerFeature: 'pipeline',
    supportedObjectKinds: [item.kind], supportedSources: getAccountLibraryActionSources(item).map((source) => source.source),
    revisionPolicy: 'none', requiredPermission: 'owner', scope: 'object', hierarchy: 'supporting',
    availability: item.references.pipelineReviewTarget
      ? { kind: 'available' }
      : { kind: 'disabled', reason: 'Exact publication evidence is unavailable. Refresh Desk before reviewing; no latest revision is substituted.' },
    commitment: 'none', automation: { kind: 'human-only', owner: 'cardforge' }, result: 'tool-opened',
  };
  const trashIndex = shared.findIndex((action) => action.id === 'library.delete-copy');
  return trashIndex < 0 ? [...shared, reviewManage] : [...shared.slice(0, trashIndex), reviewManage, ...shared.slice(trashIndex)];
};

export const matchesSourceFilter = (item: AccountLibraryItem, filter: DeskSourceFilter): boolean => {
  if (filter === 'all') return true;
  const sources = item.locations.map((location) => location.source);
  // Compatibility-only aliases for return contexts created before reflective source facets.
  if (filter === 'temporary') return sources.includes('assistant-draft');
  if (filter === 'connected') return sources.includes('google-drive') || sources.includes('local-folder');
  return sources.includes(filter);
};

export const matchesDeskViews = (item: AccountLibraryItem, viewIds: readonly string[]): boolean => {
  if (viewIds.includes('my-work') && (item.organization.publicationState === 'working' || item.organization.publicationState === 'temporary')) return true;
  if (viewIds.includes('campaigns') && item.organization.publicationState === 'campaign') return true;
  return viewIds.includes('my-published') && item.organization.publicationState === 'published';
};
