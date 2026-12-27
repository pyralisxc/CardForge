import { describe, expect, it } from 'vitest';
import { getCardTitle, getDeskSelectionLabel } from '@/features/desk/model/desk';
import { getAccountLibraryEnvironmentActions } from '@/features/storage-management/model/accountLibraryEnvironment';

describe('Desk authored card titles', () => {
  it.each(['Card Title', 'cardTitle', 'CARD_TITLE', 'Card-Name', 'card name', ' NAME ', 'Title'])('reads the authored %s header from stored card data', (key) => {
    expect(getCardTitle({ data: { [key]: 'Alpha Ember' } }, 3)).toBe('Alpha Ember');
  });

  it('preserves the existing canonical title precedence', () => {
    expect(getCardTitle({ data: { cardName: 'Canonical', name: 'Name', title: 'Title', 'Card Title': 'CSV title' } }, 0)).toBe('Canonical');
    expect(getCardTitle({ data: { 'Card Title': 'CSV title', cardName: ' ', name: 'Name', title: 'Title' } }, 0)).toBe('Name');
    expect(getCardTitle({ data: { 'Card Title': 'CSV title', name: '', title: 'Title' } }, 0)).toBe('Title');
  });

  it.each([0, 42])('preserves the authored scalar title %s', (value) => {
    expect(getCardTitle({ data: { 'Card Title': value } }, 0)).toBe(String(value));
  });

  it('skips blank titles and does not treat unrelated fields as names', () => {
    expect(getCardTitle({ data: { cardName: ' ', 'Card Title': 'Beta Tide' } }, 3)).toBe('Beta Tide');
    expect(getCardTitle({ data: { cardName: '', 'Card Title': ' ', artist: 'Not the card title' } }, 3)).toBe('Card 4');
  });
});

describe('Desk selection labels', () => {
  it('describes Sets, non-Sets, and mixed selections without merging them', () => {
    expect(getDeskSelectionLabel([{ kind: 'set' }])).toBe('Set');
    expect(getDeskSelectionLabel([{ kind: 'set' }, { kind: 'set' }])).toBe('2 Sets');
    expect(getDeskSelectionLabel([{ kind: 'campaign' }])).toBe('Campaign');
    expect(getDeskSelectionLabel([{ kind: 'set' }, { kind: 'campaign' }])).toBe('2 items');
    expect(getDeskSelectionLabel([{ kind: 'published-resource' }])).toBe('published resource');
  });
});
import { normalizeCardSet, type StoredDisplayCard } from '@/domain/cards';
import { matchesMyWorkTags } from '@/features/storage-management/model/myWorkFilter';
import { DESK_METADATA_SEPARATOR, getDeskSourceFacets, getDeskToolCard, getDeskWorkKeyboardIntent, getWorkActions, joinDeskMetadata, matchesDeskViews, matchesSourceFilter, normalizeDeskOrder, preserveDeskOrder, workDetailRecord } from '@/features/desk/model/desk';
import { normalizeDeskViewPreferences } from '@/features/desk/hooks/useDeskViewPreferences';
import {
  collectDeskWorldItems,
  getDefaultDeskWorldPosition,
  getDeskWorldBounds,
  getDeskWorldSize,
  getDeskMarqueeSelection,
  moveDeskWorldSelection,
  migrateLegacyDeskPositionToMm,
  moveDeskWorldSelectionResult,
  normalizeDeskWorldGeometry,
} from '@/features/desk/model/deskSpatialGeometry';
import type { AccountLibraryItem } from '@/features/storage-management/model/accountLibrary';

describe('Set spatial organization normalization', () => {
  it('preserves signed physical positions and lattice metadata in portable work', () => {
    const set = normalizeCardSet({
      id: 'physical-set',
      name: 'Physical Set',
      organization: {
        spatialVersion: 2,
        gridSizeMm: 2.5,
        arrangement: 'manual',
        groupBy: 'none',
        sort: 'manual',
        tags: [],
        positions: { card: { x: -12.5, y: 25 } },
      },
    });
    expect(set?.organization).toMatchObject({
      spatialVersion: 2,
      gridSizeMm: 2.5,
      positions: { card: { x: -12.5, y: 25 } },
    });
  });
});

describe('Desk tool template context', () => {
  const cards = [
    { uniqueId: 'first', templateId: 'set-front', backingTemplateId: 'set-back', data: {} },
    { uniqueId: 'selected', templateId: 'selected-front', data: {} },
    { uniqueId: 'focused', templateId: 'focused-front', data: {} },
  ] satisfies StoredDisplayCard[];

  it('uses the focused Artifact, then a selected Artifact, then the first card of the target Set', () => {
    expect(getDeskToolCard(cards, 'focused', ['selected'])?.templateId).toBe('focused-front');
    expect(getDeskToolCard(cards, 'foreign-card', ['selected'])?.templateId).toBe('selected-front');
    expect(getDeskToolCard([], null, [])).toBeUndefined();
  });

  it('preserves an explicit revision card before focused context, without needing loaded templates', () => {
    expect(getDeskToolCard(cards, 'focused', ['first', 'focused'], 'first')).toBe(cards[0]);
  });
});

describe('Desk model', () => {
  it('formats Desk metadata with the intended separator', () => {
    expect(DESK_METADATA_SEPARATOR).toBe(' · ');
    expect(joinDeskMetadata(['0 cards', 'Device only'])).toBe('0 cards · Device only');
  });

  it('opens a local Set through its project owner', () => {
    const localSet: AccountLibraryItem = {
      id: 'set:set-alpha', kind: 'set', name: 'Set Alpha',
      locations: [{ source: 'device', status: 'available', label: 'This device' }],
      details: ['0 cards', 'Device only'], sizeBytes: null, revision: null,
      updatedAt: null, expiresAt: null, webViewLink: null,
      references: { localSetId: 'set-alpha' },
      organization: { workflow: 'card-set', type: null, tags: [], source: 'none', publicationState: 'working' },
    };
    expect(getWorkActions(localSet, true)[0]).toMatchObject({
      id: 'library.open', label: 'Open Set', ownerFeature: 'project',
    });
  });

  it('keeps campaign and immutable publication ownership contextual instead of routing them as local Sets', () => {
    const remote = (id: string, references: AccountLibraryItem['references']): AccountLibraryItem => ({
      id,
      kind: references.campaignId ? 'campaign' : 'published-resource',
      name: 'Owned remote work', locations: [{ source: references.campaignId ? 'campaign' : 'pipeline', status: 'available', label: 'CardForge' }],
      details: [], sizeBytes: null, revision: '2', updatedAt: null, expiresAt: null, webViewLink: null, references,
      organization: { workflow: references.campaignId ? 'campaign' : 'published-resource', type: null, tags: [], source: 'none', publicationState: references.campaignId ? 'campaign' : 'published' },
    });
    expect(getWorkActions(remote('campaign:summer', { campaignId: 'summer' }), true)[0]).toMatchObject({
      label: 'Open campaign workspace', ownerFeature: 'marketing-content',
    });
    expect(getWorkActions(remote('pipeline:lineage', { pipelineLineageId: 'lineage', pipelineAssetType: 'assets' }), true)[0]).toMatchObject({
      label: 'Open published work', ownerFeature: 'pipeline',
    });
  });

  it('keeps a focused work item\'s real kind for shared action applicability', () => {
    const draft: AccountLibraryItem = {
      id: 'working-draft:brief', kind: 'working-draft', name: 'Private brief',
      locations: [{ source: 'assistant-draft', status: 'temporary', label: 'Private working draft' }],
      details: [], sizeBytes: null, revision: '2', updatedAt: null, expiresAt: null, webViewLink: null,
      references: { workingDraftId: 'brief' },
      organization: { workflow: 'assistant-document', type: null, tags: [], source: 'none', publicationState: 'temporary' },
    };
    expect(workDetailRecord(draft).kind).toBe('working-draft');
  });

  it('offers guest folder reopening without claiming unloaded work is available', () => {
    const item: AccountLibraryItem = {
      id: 'local-folder-work:saved', kind: 'set', name: 'Saved work',
      locations: [{ source: 'local-folder', status: 'attached', label: 'Folder' }],
      details: ['Saved folder work'], sizeBytes: null, revision: 'a'.repeat(64), updatedAt: null, expiresAt: null, webViewLink: null,
      references: { localFolder: true, localFolderWorkId: 'saved' },
      organization: { workflow: 'card-set', type: null, tags: [], source: 'none', publicationState: 'working' },
    };
    expect(workDetailRecord(item)).toMatchObject({ status: 'Saved file · not loaded', tone: 'neutral' });
    expect(getWorkActions(item, true)[0]).toMatchObject({ label: 'Open saved Set', requiredPermission: 'guest', ownerFeature: 'project' });
    expect(getAccountLibraryEnvironmentActions(item).find((action) => action.id === 'library.open'))
      .toMatchObject({ label: 'Open saved Set', requiredPermission: 'guest', ownerFeature: 'project' });
  });

  it('normalizes unsafe persisted Set geometry without discarding valid organization', () => {
    expect(normalizeCardSet({
      id: 'set:organized', name: 'Organized',
      organization: {
        arrangement: 'manual', groupBy: 'field', groupField: 'faction',
        sort: 'field-value', sortField: 'rank', tags: [{ id: 'tag:red', label: 'Red' }],
        positions: { 'card:one': { x: 12, y: 24 }, bad: { x: 'no', y: 2 } },
      },
    })?.organization).toEqual({
      arrangement: 'manual', groupBy: 'field', groupField: 'faction',
      sort: 'field-value', sortField: 'rank', tags: [{ id: 'tag:red', label: 'Red' }],
      positions: { 'card:one': { x: 12, y: 24 } },
    });
  });

  it('keeps the accessibility/default projection while admitting new and removing stale work', () => {
    expect(normalizeDeskOrder(['set:a', 'set:b', 'set:c'], ['set:c', 'missing', 'set:a'])).toEqual(['set:c', 'set:a', 'set:b']);
  });

  it('keeps temporarily absent source identities in the persisted Desk order', () => {
    expect(preserveDeskOrder(['set:a', 'set:b'], ['drive:later', 'set:a'])).toEqual(['drive:later', 'set:a', 'set:b']);
    expect(normalizeDeskOrder(['set:a', 'set:b'], preserveDeskOrder(['set:a', 'set:b'], ['drive:later', 'set:a']))).toEqual(['set:a', 'set:b']);
  });

  it('derives source facets only from sources present on the current Desk', () => {
    const item = (id: string, source: AccountLibraryItem['locations'][number]['source'], label: string): AccountLibraryItem => ({
      id,
      kind: 'set',
      name: id,
      locations: [{ source, status: 'available', label }],
      details: [],
      sizeBytes: null,
      revision: null,
      updatedAt: null,
      expiresAt: null,
      webViewLink: null,
      references: {},
      organization: { workflow: 'card-set', type: null, tags: [], source: 'none', publicationState: 'working' },
    });
    const device = item('device-set', 'device', 'This device');
    const drive = item('drive-set', 'google-drive', 'Google Drive');
    expect(getDeskSourceFacets([device, drive])).toEqual([
      { id: 'device', label: 'This device', count: 1 },
      { id: 'google-drive', label: 'Google Drive', count: 1 },
    ]);
    expect(getDeskSourceFacets([{
      ...device,
      locations: [
        ...device.locations,
        { source: 'device', status: 'attached', label: 'This device' },
      ],
    }])).toEqual([{ id: 'device', label: 'This device', count: 1 }]);
    expect(matchesSourceFilter(device, 'device')).toBe(true);
    expect(matchesSourceFilter(device, 'google-drive')).toBe(false);
    expect(matchesSourceFilter(drive, 'connected')).toBe(true);
  });

  it('keeps keyboard selection separate from deliberate Set opening', () => {
    expect(getDeskWorkKeyboardIntent(' ', false)).toBe('select');
    expect(getDeskWorkKeyboardIntent(' ', true)).toBe('select-additive');
    expect(getDeskWorkKeyboardIntent('Enter', false)).toBe('open');
    expect(getDeskWorkKeyboardIntent('ArrowRight', false)).toBe('none');
  });

  it('supports any/all tag filters without treating user labels as permissions', () => {
    const item: AccountLibraryItem = {
      id: 'set:postcards', kind: 'set', name: 'Postcards', locations: [{ source: 'device', status: 'available', label: 'This device' }],
      details: [], sizeBytes: null, revision: null, updatedAt: null, expiresAt: null, webViewLink: null, references: { localSetId: 'postcards' },
      organization: { workflow: 'card-set', type: 'Postcards', tags: ['launch', 'print'], source: 'portable', publicationState: 'working' },
    };
    expect(matchesMyWorkTags(item, ['launch', 'archive'], 'any')).toBe(true);
    expect(matchesMyWorkTags(item, ['launch', 'print'], 'all')).toBe(true);
    expect(matchesMyWorkTags(item, ['launch', 'archive'], 'all')).toBe(false);
    expect(matchesDeskViews(item, ['my-work'])).toBe(true);
    expect(matchesDeskViews(item, ['campaigns'])).toBe(false);
  });

  it('keeps resumable temporary Studio work in the quiet My work view', () => {
    const draft: AccountLibraryItem = {
      id: 'working-draft:concept', kind: 'working-draft', name: 'Private concept',
      locations: [{ source: 'assistant-draft', status: 'temporary', label: 'Private working draft' }],
      details: [], sizeBytes: null, revision: '2', updatedAt: null, expiresAt: '2026-09-08T00:00:00.000Z', webViewLink: null,
      references: { workingDraftId: 'concept' },
      organization: { workflow: 'assistant-document', type: null, tags: [], source: 'none', publicationState: 'temporary' },
    };

    expect(matchesDeskViews(draft, ['my-work'])).toBe(true);
  });

  it('defaults saved Desk preferences to quiet My work and preserves custom multi-select values', () => {
    expect(normalizeDeskViewPreferences(null)).toMatchObject({ views: ['my-work'], types: [], tags: [], sources: [] });
    expect(normalizeDeskViewPreferences({
      views: ['my-work', 'my-published'], types: ['Postcards'], tags: ['launch', 'print'],
      sources: ['device', 'google-drive'], tagMatch: 'all', saved: [{ id: 'launch', name: 'Launch work', views: ['my-work'], types: ['Postcards'], tags: ['launch'], sources: ['device'], tagMatch: 'any' }],
    })).toMatchObject({ views: ['my-work', 'my-published'], types: ['Postcards'], tags: ['launch', 'print'], sources: ['device', 'google-drive'], tagMatch: 'all', saved: [{ name: 'Launch work' }] });
  });

  it('keeps Update attention opt-in in current and saved Desk views', () => {
    expect(normalizeDeskViewPreferences(null).updatesOnly).toBeUndefined();
    const preferences = normalizeDeskViewPreferences({ updatesOnly: true, saved: [
      { id: 'updates', name: 'Needs review', views: ['my-work'], updatesOnly: true },
      { id: 'all', name: 'All work', views: ['my-work'] },
    ] });
    expect(preferences.updatesOnly).toBe(true);
    expect(preferences.saved.map((view) => view.updatesOnly)).toEqual([true, undefined]);
  });

  it('migrates legacy pixels into versioned signed world geometry without clipping authored positions', () => {
    const geometry = normalizeDeskWorldGeometry({
      'set:one': { x: 120, y: 160 },
      'set:far': { x: 4_200, y: 2_600 },
      bad: { x: 'no', y: 2 },
    });
    expect(geometry).toEqual({
      version: 4,
      positions: {
        'set:one': migrateLegacyDeskPositionToMm({ x: 120, y: 160, z: 0 }),
        'set:far': migrateLegacyDeskPositionToMm({ x: 4_200, y: 2_600, z: 1 }),
      },
    });
  });

  it('migrates legacy Desk pixels once into signed physical millimeters', async () => {
    const { LEGACY_DESK_UNITS_PER_MM, normalizeDeskWorldGeometry } = await import('@/features/desk/model/deskSpatialGeometry');
    const geometry = normalizeDeskWorldGeometry({
      version: 3,
      positions: { one: { x: LEGACY_DESK_UNITS_PER_MM * 100, y: -LEGACY_DESK_UNITS_PER_MM * 50, z: 1 } },
    });
    expect(geometry.version).toBe(4);
    expect(geometry.positions.one).toEqual({ x: 100, y: -50, z: 1 });
  });

  it('gives unplaced Sets stable content-space anchors independent of device size', () => {
    expect(getDefaultDeskWorldPosition(0)).toEqual(migrateLegacyDeskPositionToMm({ x: 484, y: 168, z: 0 }));
    expect(getDefaultDeskWorldPosition(8)).toEqual(migrateLegacyDeskPositionToMm({ x: 502, y: 184, z: 8 }));
  });

  it('moves a Desk selection through signed space without relocating siblings', () => {
    const items = [
      { id: 'set:one', x: 10, y: 100, z: 1, width: 200, height: 240 },
      { id: 'set:two', x: 250, y: 120, z: 2, width: 200, height: 240 },
      { id: 'set:three', x: 480, y: 180, z: 3, width: 200, height: 240 },
    ];
    expect(moveDeskWorldSelection({ items, selectedIds: ['set:one', 'set:two'], delta: { x: -100, y: -100 } })).toEqual({
      'set:one': { x: -90, y: 0, z: 1 },
      'set:two': { x: 150, y: 20, z: 2 },
    });
    const moved = moveDeskWorldSelectionResult({
      items,
      selectedIds: ['set:one', 'set:two'],
      delta: { x: -100, y: -100 },
    });
    expect(moved.affectedIds).toEqual(['set:one', 'set:two']);
    expect(moved.positions['set:three']).toBeUndefined();
    expect(items[2]).toEqual({ id: 'set:three', x: 480, y: 180, z: 3, width: 200, height: 240 });

    const signedBounds = getDeskWorldBounds([
      { x: -400, y: -200, width: 200, height: 240 },
      { x: 500, y: 300, width: 200, height: 240 },
    ]);
    expect(signedBounds).toEqual({ left: -400, top: -200, right: 700, bottom: 540 });
    expect(getDeskWorldSize([
      { x: -400, y: -200, width: 200, height: 240 },
      { x: 500, y: 300, width: 200, height: 240 },
    ])).toEqual({ width: 1124, height: 764 });
  });

  it('preserves persisted positions beyond the former fixed Desk box', () => {
    expect(normalizeDeskWorldGeometry({
      version: 2,
      positions: {
        'set:beyond-old-box': { x: 4_200, y: 2_600, z: 4 },
      },
    }).positions['set:beyond-old-box']).toEqual(
      migrateLegacyDeskPositionToMm({ x: 4_200, y: 2_600, z: 4 }),
    );
    expect(normalizeDeskWorldGeometry({
      version: 4,
      positions: {
        'set:signed': { x: -420, y: -260, z: 5 },
      },
    }).positions['set:signed']).toEqual({ x: -420, y: -260, z: 5 });
  });

  it('collects the Desk object data contract used by real spatial controls', () => {
    const projection = { scale: 1, offsetX: 0, offsetY: 0 };
    const tile = {
      dataset: { deskSetObjectId: 'set:one' },
      getBoundingClientRect: () => ({
        left: 10 + projection.offsetX + 100 * projection.scale,
        top: 20 + projection.offsetY + 120 * projection.scale,
        width: 200 * projection.scale,
        height: 240 * projection.scale,
      }),
    };
    expect(collectDeskWorldItems({
      tiles: [tile],
      bounds: { left: 10, top: 20 },
      projection,
      positions: {},
    })).toEqual([{ id: 'set:one', x: 100, y: 120, z: 0, width: 200, height: 240 }]);
  });

  it('selects only visible Desk objects intersecting a marquee', () => {
    const hits = getDeskMarqueeSelection([
      { id: 'set:one', x: 10, y: 100, z: 1, width: 100, height: 100 },
      { id: 'set:two', x: 300, y: 100, z: 2, width: 100, height: 100 },
      { id: 'set:hidden', x: 30, y: 120, z: 3, width: 50, height: 50, hidden: true },
    ], { left: 0, top: 80, right: 150, bottom: 240 });
    expect(hits).toEqual(['set:one']);
  });
});
