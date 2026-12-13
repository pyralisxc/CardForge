import { describe, expect, it } from 'vitest';

import { reconcileCardSets, resolveActiveCardSet, upgradeLegacySetLayout, type CardSet, type StoredDisplayCard } from '@/domain/cards';
import type { TCGCardTemplate } from '@/domain/templates';
import {
  createCardSetTransfer,
  createCardTransfer,
  parseCardForgeTransferValue,
} from '@/features/project/model/cardTransfer';
import { parseProjectDocumentValue } from '@/features/project/model/projectDocument';

const template: TCGCardTemplate = {
  id: 'template-front',
  name: 'Front',
  aspectRatio: '63:88',
  templateSource: 'user',
  templateLibrarySource: 'personal',
  freeformCanvas: { width: 630, height: 880, elements: [] },
};

const card: StoredDisplayCard = {
  uniqueId: 'card-1',
  templateId: 'template-front',
  setId: 'set-clash',
  setName: 'Clash of Fists',
  data: { title: 'Stone Slam' },
};

const set: CardSet = {
  id: 'set-clash',
  name: 'Clash of Fists',
  templateIds: ['template-front'],
};

describe('first-class local card sets', () => {
  it('promotes legacy card membership into set records without duplicating ids', () => {
    const result = reconcileCardSets({
      cardSets: [],
      activeCardSet: { id: set.id, name: set.name },
      storedCards: [card, { ...card, uniqueId: 'card-2' }],
    });
    expect(result).toEqual([set]);
    expect(resolveActiveCardSet({ cardSets: result, preferredId: set.id })).toEqual(set);
  });

  it('upgrades legacy version-1 project files by deriving their set registry and Template references', () => {
    const parsed = parseProjectDocumentValue({
      version: 1,
      userTemplates: [template],
      storedCards: [card],
      appearanceStyles: [],
      exportSettings: {},
      customAssets: {},
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.document.cardSets).toEqual([set]);
    expect(parsed.document.activeCardSetId).toBe(set.id);
  });

  it('exports a self-contained set transfer and a one-card transfer', () => {
    const backedCard = { ...card, backingTemplateId: 'official-template' };
    const templates: TCGCardTemplate[] = [
      template,
      { ...template, id: 'official-template', templateSource: 'default', templateLibrarySource: 'pipeline' },
      { ...template, id: 'unrelated-personal' },
    ];
    const setTransfer = createCardSetTransfer({
      set,
      storedCards: [backedCard],
      templates,
    });
    expect(setTransfer).toMatchObject({
      cardforgeTransfer: 1,
      kind: 'set',
      sets: [set],
      cards: [backedCard],
    });
    expect(setTransfer.templates.map((candidate) => candidate.id)).toEqual(['template-front']);
    expect(parseCardForgeTransferValue(setTransfer)?.kind).toBe('set');

    const cardTransfer = createCardTransfer({ card: backedCard, set, templates });
    expect(cardTransfer.kind).toBe('card');
    expect(cardTransfer.cards).toHaveLength(1);
    expect(cardTransfer.templates.map((candidate) => candidate.id)).toEqual(['template-front']);
    expect(cardTransfer.cards[0]?.backingTemplateId).toBe('official-template');
    expect(parseCardForgeTransferValue(cardTransfer)?.cards[0]?.uniqueId).toBe('card-1');
  });
});

describe('Set spatial upgrade on load', () => {
  const organization = { arrangement: 'grid' as const, groupBy: 'none' as const, sort: 'manual' as const, tags: [] };

  it('upgrades an older Set layout to millimetres once, keeping its arrangement', () => {
    const upgraded = upgradeLegacySetLayout({ id: 'set-old', name: 'Old Set', organization: { ...organization, positions: { a: { x: 176, y: 352 } } } });
    expect(upgraded.organization).toMatchObject({ spatialVersion: 2, arrangement: 'grid', positions: { a: { x: 63, y: 126 } } });
    expect(upgradeLegacySetLayout(upgraded)).toBe(upgraded);
  });

  it('leaves current Sets and Sets without positions untouched', () => {
    const current: CardSet = { id: 'set-new', name: 'New Set', organization: { ...organization, spatialVersion: 2, positions: { a: { x: 10, y: 20 } } } };
    const empty: CardSet = { id: 'set-empty', name: 'Empty Set', organization: { ...organization, positions: {} } };
    expect(upgradeLegacySetLayout(current)).toBe(current);
    expect(upgradeLegacySetLayout(empty)).toBe(empty);
  });
});
