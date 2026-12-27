import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultFreeformCanvas, reconstructMinimalTemplateObject } from '@/domain/templates';
import { clearEditorPreferenceStorage, readEditorPreferenceStorage, writeEditorPreferenceStorage } from '@/features/project/client/editorPreferenceStorage';
import { setProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { writeProjectPreference } from '@/features/project/client/persistence-preferences';
import { createBrowserKeyValueStorage } from '@/features/project/persistence/indexedDbStorage';
import { readUpdateNoticeReceipts, writeUpdateNoticeAcknowledgement } from '@/features/project/client/updateNoticeStorage';
import { updateNoticeKey } from '@/features/project/model/updateNotices';
import { selectAllTemplates, selectGeneratedDisplayCards, useProjectStore } from '@/features/project/client/workspace';
import type { StoredDisplayCard } from '@/domain/cards';
import type { TCGCardTemplate } from '@/domain/templates';

describe('app store helpers', () => {
  beforeEach(() => {
    useProjectStore.setState({
      defaultTemplates: [],
      userTemplates: [],
      storedCards: [],
      cardRemovalRecoveries: [],
      activeCardSet: {
        id: 'active-card-set',
        name: 'Untitled Set',
      },
      cardSets: [{ id: 'active-card-set', name: 'Untitled Set' }],
      generatorSelectedTemplateId: null,
      templateEditorSelectedTemplateId: null,
      editingCardUniqueId: null,
      isEditDialogOpen: false,
      pdfDuplexLayout: 'separate-pages',
    });
  });

  it('reconstructs an empty new template with a freeform canvas', () => {
    const template = reconstructMinimalTemplateObject({
      id: '',
      name: 'Recovered Template',
    });

    expect(template.id).toBeTruthy();
    expect(template.name).toBe('Recovered Template');
    expect(template.freeformCanvas).toBeDefined();
    expect(template.freeformCanvas?.elements.length).toBeGreaterThan(0);
  });

  it('shows one locally owned template when a local design shares a Pipeline id', () => {
    const pipelineTemplate = reconstructMinimalTemplateObject({
      id: 'shared-template',
      name: 'Pipeline design',
      templateSource: 'default',
    });
    const localTemplate = reconstructMinimalTemplateObject({
      id: 'shared-template',
      name: 'Local design',
      templateSource: 'user',
    });

    expect(selectAllTemplates({
      defaultTemplates: [pipelineTemplate],
      userTemplates: [localTemplate],
    })).toEqual([localTemplate]);
  });

  it('preserves authored canvas data while repairing missing element identities', () => {
    const template = reconstructMinimalTemplateObject({
      id: 'template-1',
      name: 'Template',
      aspectRatio: '63:88',
      freeformCanvas: {
        width: 630,
        height: 880,
        elements: [
          { id: 'el-1', type: 'text', name: 'Title', x: 0, y: 0, width: 200, height: 50, zIndex: 1, content: 'Test' },
          { id: '', type: 'text', name: '', x: 10, y: 20, width: 200, height: 60, zIndex: 3, content: '{{title:"Name"}}' },
        ],
      },
    });

    expect(template.freeformCanvas?.elements).toHaveLength(2);
    expect(template.freeformCanvas?.elements[0].id).toBe('el-1');
    expect(template.freeformCanvas?.width).toBe(630);
    expect(template.freeformCanvas?.elements[1].id).toBeTruthy();
    expect(template.freeformCanvas?.elements[1].content).toBe('{{title:"Name"}}');
  });

  it('drops legacy template-owned backing fields when reconstructing templates', () => {
    const template = reconstructMinimalTemplateObject({
      id: 'duplex-template',
      name: 'Duplex',
      aspectRatio: '63:88',
      backingTemplateId: 'legacy-back',
      freeformCanvas: {
        width: 630,
        height: 880,
        elements: [{ id: 'front-el', type: 'text', name: 'Front Title', x: 0, y: 0, width: 200, height: 50, zIndex: 1, content: 'Front' }],
      },
      backCanvas: {
        width: 630,
        height: 880,
        elements: [{ id: 'back-el', type: 'text', name: 'Back Title', x: 10, y: 10, width: 200, height: 50, zIndex: 1, content: 'Back' }],
      },
    } as unknown as Partial<TCGCardTemplate>);

    expect(template.freeformCanvas?.elements[0].content).toBe('Front');
    expect('backCanvas' in template).toBe(false);
    expect('backingTemplateId' in template).toBe(false);
  });

  it('selects generated cards only when their template still exists', () => {
    const template: TCGCardTemplate = reconstructMinimalTemplateObject({
      id: 'template-1',
      name: 'Template',
    });
    const storedCards: StoredDisplayCard[] = [
      { uniqueId: 'card-1', templateId: 'template-1', data: { cardName: 'Kept' } },
      { uniqueId: 'card-2', templateId: 'missing-template', data: { cardName: 'Skipped' } },
    ];

    const cards = selectGeneratedDisplayCards({
      defaultTemplates: [],
      userTemplates: [template],
      storedCards,
    } as unknown as Parameters<typeof selectGeneratedDisplayCards>[0]);

    expect(cards).toHaveLength(1);
    expect(cards[0].uniqueId).toBe('card-1');
    expect(cards[0].template.id).toBe('template-1');
  });

  it('resolves a generated card backing from the stored card set snapshot', () => {
    const backingTemplate: TCGCardTemplate = reconstructMinimalTemplateObject({
      id: 'obsidian-back',
      name: 'Obsidian Back',
      templateUsage: 'back-preset',
      freeformCanvas: {
        width: 630,
        height: 880,
        elements: [{ id: 'back-mark', type: 'text', name: 'Back Mark', x: 0, y: 0, width: 200, height: 50, zIndex: 1, content: 'Static Back' }],
      },
    });
    const frontTemplate: TCGCardTemplate = reconstructMinimalTemplateObject({
      id: 'front-template',
      name: 'Front Template',
    });

    const cards = selectGeneratedDisplayCards({
      defaultTemplates: [backingTemplate],
      userTemplates: [frontTemplate],
      storedCards: [{
        uniqueId: 'card-with-back',
        templateId: 'front-template',
        backingTemplateId: 'obsidian-back',
        setId: 'set-1',
        setName: 'Arcane Deck',
        data: { cardName: 'Front Data' },
        backingData: { backTitle: 'Generated Back Data' },
      }],
    } as unknown as Parameters<typeof selectGeneratedDisplayCards>[0]);

    expect(cards).toHaveLength(1);
    expect(cards[0].template.id).toBe('front-template');
    expect(cards[0].setId).toBe('set-1');
    expect(cards[0].setName).toBe('Arcane Deck');
    expect(cards[0].backingTemplateId).toBe('obsidian-back');
    expect(cards[0].backingTemplate?.id).toBe('obsidian-back');
    expect(cards[0].backingTemplate?.freeformCanvas?.elements[0].content).toBe('Static Back');
    expect(cards[0].backingData).toEqual({ backTitle: 'Generated Back Data' });
  });

  it('clears a selected back when the front changes to an incompatible format', () => {
    const pokerFront = reconstructMinimalTemplateObject({ id: 'poker-front', name: 'Poker', formatId: 'poker' });
    const tarotFront = reconstructMinimalTemplateObject({ id: 'tarot-front', name: 'Tarot', formatId: 'tarot' });
    const pokerBack = reconstructMinimalTemplateObject({
      id: 'poker-back',
      name: 'Poker back',
      formatId: 'poker',
      templateUsage: 'back-preset',
    });
    useProjectStore.setState({
      defaultTemplates: [pokerFront, tarotFront, pokerBack],
      generatorSelectedTemplateId: 'poker-front',
      generatorSelectedBackingTemplateId: 'poker-back',
    });

    useProjectStore.getState().setGeneratorSelectedTemplateId('tarot-front');

    expect(useProjectStore.getState().generatorSelectedTemplateId).toBe('tarot-front');
    expect(useProjectStore.getState().generatorSelectedBackingTemplateId).toBeNull();
  });

  it('rejects an incompatible back selection', () => {
    const pokerFront = reconstructMinimalTemplateObject({ id: 'poker-front', name: 'Poker', formatId: 'poker' });
    const tarotBack = reconstructMinimalTemplateObject({
      id: 'tarot-back',
      name: 'Tarot back',
      formatId: 'tarot',
      templateUsage: 'back-preset',
    });
    useProjectStore.setState({
      defaultTemplates: [pokerFront, tarotBack],
      generatorSelectedTemplateId: 'poker-front',
    });

    useProjectStore.getState().setGeneratorSelectedBackingTemplateId('tarot-back');

    expect(useProjectStore.getState().generatorSelectedBackingTemplateId).toBeNull();
  });

  it('accepts a compatible Generator back without changing Set identity', () => {
    const pokerFront = reconstructMinimalTemplateObject({ id: 'poker-front', name: 'Poker', formatId: 'poker' });
    const pokerBack = reconstructMinimalTemplateObject({
      id: 'poker-back',
      name: 'Poker back',
      formatId: 'poker',
      templateUsage: 'back-preset',
    });
    useProjectStore.setState({
      defaultTemplates: [pokerFront, pokerBack],
      generatorSelectedTemplateId: 'poker-front',
    });

    useProjectStore.getState().setGeneratorSelectedBackingTemplateId('poker-back');

    expect(useProjectStore.getState().generatorSelectedBackingTemplateId).toBe('poker-back');
    expect(useProjectStore.getState().activeCardSet).toEqual({ id: 'active-card-set', name: 'Untitled Set' });
  });

  it('keeps the Generator set selection stable when Layout Studio opens a card back', () => {
    const pokerFront = reconstructMinimalTemplateObject({ id: 'poker-front', name: 'Poker', formatId: 'poker' });
    const pokerBack = reconstructMinimalTemplateObject({
      id: 'poker-back',
      name: 'Poker back',
      formatId: 'poker',
      templateUsage: 'back-preset',
    });
    useProjectStore.setState({
      defaultTemplates: [pokerFront, pokerBack],
      generatorSelectedTemplateId: 'poker-front',
      generatorSelectedBackingTemplateId: 'poker-back',
      templateEditorSelectedTemplateId: 'poker-front',
    });

    useProjectStore.getState().setTemplateEditorSelectedTemplateId('poker-back');

    expect(useProjectStore.getState()).toMatchObject({
      generatorSelectedTemplateId: 'poker-front',
      generatorSelectedBackingTemplateId: 'poker-back',
      templateEditorSelectedTemplateId: 'poker-back',
    });
  });

  it('repairs legacy persisted state that used a card back as the Generator front selection', () => {
    const pokerFront = reconstructMinimalTemplateObject({ id: 'poker-front', name: 'Poker', formatId: 'poker' });
    const pokerBack = reconstructMinimalTemplateObject({
      id: 'poker-back',
      name: 'Poker back',
      formatId: 'poker',
      templateUsage: 'back-preset',
    });
    useProjectStore.setState({
      defaultTemplates: [pokerFront, pokerBack],
      generatorSelectedTemplateId: 'poker-back',
      generatorSelectedBackingTemplateId: 'poker-back',
      templateEditorSelectedTemplateId: null,
    });

    useProjectStore.getState()._rehydrateCallback();

    expect(useProjectStore.getState()).toMatchObject({
      generatorSelectedTemplateId: 'poker-front',
      templateEditorSelectedTemplateId: 'poker-front',
      activeCardSet: { id: 'active-card-set', name: 'Untitled Set' },
    });
  });

  it('retargets existing card backs without changing their front designs', () => {
    const newBack = reconstructMinimalTemplateObject({ id: 'back-new', name: 'New Back', templateSource: 'user', templateUsage: 'back-preset' });
    const frontOne = reconstructMinimalTemplateObject({ id: 'front-1', name: 'Front One', templateSource: 'user' });
    const frontTwo = reconstructMinimalTemplateObject({ id: 'front-2', name: 'Front Two', templateSource: 'user' });
    const oldBack = reconstructMinimalTemplateObject({ id: 'back-old', name: 'Old Back', templateSource: 'user', templateUsage: 'back-preset' });
    useProjectStore.setState({
      userTemplates: [newBack, frontOne, frontTwo, oldBack],
      cardSets: [{ id: 'active-card-set', name: 'Untitled Set', templateIds: ['front-1', 'front-2', 'back-old'] }],
      activeCardSet: { id: 'active-card-set', name: 'Untitled Set', templateIds: ['front-1', 'front-2', 'back-old'] },
      storedCards: [
        { uniqueId: 'card-1', templateId: 'front-1', backingTemplateId: 'back-old', data: {} },
        { uniqueId: 'card-2', templateId: 'front-2', backingTemplateId: null, data: {} },
      ],
    });

    useProjectStore.getState().retargetGeneratedCardsBackingTemplate('back-old', 'back-new');

    const workingBackId = useProjectStore.getState().storedCards[0]?.backingTemplateId;
    expect(workingBackId).not.toBe('back-new');
    expect(useProjectStore.getState().storedCards).toEqual([
      { uniqueId: 'card-1', templateId: 'front-1', backingTemplateId: workingBackId, data: {} },
      { uniqueId: 'card-2', templateId: 'front-2', backingTemplateId: null, data: {} },
    ]);
  });

  it('selects generated cards that use a freeform template', () => {
    const template: TCGCardTemplate = reconstructMinimalTemplateObject({
      id: 'freeform-template',
      name: 'Freeform',
      aspectRatio: '63:88',
      freeformCanvas: createDefaultFreeformCanvas(),
    });
    const storedCards: StoredDisplayCard[] = [
      { uniqueId: 'card-freeform', templateId: 'freeform-template', data: { cardName: 'Kept' } },
    ];

    const cards = selectGeneratedDisplayCards({
      defaultTemplates: [template],
      userTemplates: [],
      storedCards,
    } as unknown as Parameters<typeof selectGeneratedDisplayCards>[0]);

    expect(cards).toHaveLength(1);
    expect(cards[0].template.freeformCanvas).toBeDefined();
  });

  it('retains and selects at least 1000 generated cards for the release batch floor', () => {
    const template: TCGCardTemplate = reconstructMinimalTemplateObject({
      id: 'bulk-floor-template',
      name: 'Bulk Floor',
      aspectRatio: '63:88',
      freeformCanvas: createDefaultFreeformCanvas(),
    });
    const storedCards: StoredDisplayCard[] = Array.from({ length: 1000 }, (_, index) => ({
      uniqueId: `bulk-floor-${index + 1}`,
      templateId: 'bulk-floor-template',
      data: { cardName: `Bulk Card ${index + 1}` },
    }));

    const cards = selectGeneratedDisplayCards({
      defaultTemplates: [template],
      userTemplates: [],
      storedCards,
    } as unknown as Parameters<typeof selectGeneratedDisplayCards>[0]);

    expect(cards).toHaveLength(1000);
    expect(cards[0].data.cardName).toBe('Bulk Card 1');
    expect(cards[999].data.cardName).toBe('Bulk Card 1000');
  });

  it('preserves generated output field style metadata through local storage shape and selectors', () => {
    const template: TCGCardTemplate = reconstructMinimalTemplateObject({
      id: 'styled-template',
      name: 'Styled Template',
      aspectRatio: '63:88',
      freeformCanvas: createDefaultFreeformCanvas(),
    });

    useProjectStore.setState({
      defaultTemplates: [template],
      userTemplates: [],
    });

    useProjectStore.getState().addGeneratedCards([{
      template,
      uniqueId: 'styled-card',
      data: {
        cardName: 'Avery',
        '__cardforgeFieldStyle.cardName.textColor': '#00ffaa',
      },
    }]);

    const workingTemplateId = useProjectStore.getState().storedCards[0]?.templateId;
    expect(workingTemplateId).not.toBe('styled-template');
    expect(useProjectStore.getState().cardSets[0]?.templateIds).toContain(workingTemplateId);
    expect(useProjectStore.getState().storedCards).toEqual([{
      uniqueId: 'styled-card',
      templateId: workingTemplateId,
      backingTemplateId: null,
      setId: 'active-card-set',
      setName: 'Untitled Set',
      data: {
        cardName: 'Avery',
        '__cardforgeFieldStyle.cardName.textColor': '#00ffaa',
      },
    }]);

    const cards = selectGeneratedDisplayCards(useProjectStore.getState());
    expect(cards[0].data['__cardforgeFieldStyle.cardName.textColor']).toBe('#00ffaa');
  });

  it('organizes selected cards as one native project mutation', () => {
    useProjectStore.setState({
      cardSets: [
        { id: 'set-a', name: 'Set A' },
        { id: 'set-b', name: 'Set B' },
      ],
      activeCardSet: { id: 'set-a', name: 'Set A' },
      userTemplates: [
        reconstructMinimalTemplateObject({ id: 'template', name: 'Template', templateSource: 'user' }),
        reconstructMinimalTemplateObject({ id: 'template-b', name: 'Template B', templateSource: 'user' }),
      ],
      storedCards: [
        { uniqueId: 'a-1', templateId: 'template', setId: 'set-a', setName: 'Set A', data: {} },
        { uniqueId: 'a-2', templateId: 'template', setId: 'set-a', setName: 'Set A', data: {} },
        { uniqueId: 'a-3', templateId: 'template', setId: 'set-a', setName: 'Set A', data: {} },
        { uniqueId: 'b-1', templateId: 'template-b', setId: 'set-b', setName: 'Set B', data: {} },
      ],
    });

    expect(useProjectStore.getState().reorderGeneratedCard('a-3', 'earlier')).toBe(true);
    expect(useProjectStore.getState().storedCards.map((card) => card.uniqueId))
      .toEqual(['a-1', 'a-3', 'a-2', 'b-1']);

    expect(useProjectStore.getState().moveGeneratedCardsToSet(['a-1', 'a-3'], 'set-b')).toBe(2);
    expect(useProjectStore.getState().storedCards.filter((card) => card.setId === 'set-b').map((card) => card.uniqueId))
      .toEqual(['a-1', 'a-3', 'b-1']);

    expect(useProjectStore.getState().removeGeneratedCards(['a-1', 'a-3'])).toBe(2);
    expect(useProjectStore.getState().storedCards.map((card) => card.uniqueId))
      .toEqual(['a-2', 'b-1']);
  });

  it('preserves generated output field style metadata when importing local stored cards', () => {
    const template: TCGCardTemplate = reconstructMinimalTemplateObject({
      id: 'import-template',
      name: 'Import Template',
      aspectRatio: '63:88',
      freeformCanvas: createDefaultFreeformCanvas(),
    });

    useProjectStore.setState({
      defaultTemplates: [template],
      userTemplates: [],
    });

    const result = useProjectStore.getState().setStoredCardsFromFile([{
      uniqueId: 'imported-styled-card',
      templateId: 'import-template',
      data: {
        cardName: 'Imported',
        '__cardforgeFieldStyle.cardName.fontWeight': 'font-semibold',
      },
    }]);

    expect(result).toEqual({ successCount: 1, skippedCount: 0 });
    expect(useProjectStore.getState().storedCards[0].data['__cardforgeFieldStyle.cardName.fontWeight']).toBe('font-semibold');
  });

  it('merges imported stored cards without clearing existing generated outputs', () => {
    const existingTemplate = reconstructMinimalTemplateObject({
      id: 'existing-template',
      name: 'Existing Template',
      aspectRatio: '63:88',
      freeformCanvas: createDefaultFreeformCanvas(),
    });
    const importedTemplate = reconstructMinimalTemplateObject({
      id: 'import-template',
      name: 'Import Template',
      aspectRatio: '63:88',
      freeformCanvas: createDefaultFreeformCanvas(),
    });

    useProjectStore.setState({
      defaultTemplates: [existingTemplate, importedTemplate],
      userTemplates: [],
      storedCards: [
        { uniqueId: 'existing-card', templateId: 'existing-template', data: { cardName: 'Kept' } },
        { uniqueId: 'updated-card', templateId: 'existing-template', data: { cardName: 'Old' } },
      ],
    });

    const result = useProjectStore.getState().mergeStoredCardsFromFile([
      { uniqueId: 'updated-card', templateId: 'import-template', data: { cardName: 'Updated' } },
      { uniqueId: 'new-card', templateId: 'import-template', data: { cardName: 'New' } },
      { uniqueId: 'missing-template-card', templateId: 'missing-template', data: {} },
    ]);

    expect(result).toEqual({ successCount: 2, skippedCount: 1 });
    const importedTemplateId = useProjectStore.getState().storedCards.find((card) => card.uniqueId === 'new-card')?.templateId;
    expect(importedTemplateId).not.toBe('import-template');
    expect(useProjectStore.getState().storedCards).toEqual([
      { uniqueId: 'existing-card', templateId: 'existing-template', data: { cardName: 'Kept' } },
      {
        uniqueId: 'updated-card',
        templateId: importedTemplateId,
        backingTemplateId: null,
        setId: 'active-card-set',
        setName: 'Untitled Set',
        data: { cardName: 'Updated' },
      },
      {
        uniqueId: 'new-card',
        templateId: importedTemplateId,
        backingTemplateId: null,
        setId: 'active-card-set',
        setName: 'Untitled Set',
        data: { cardName: 'New' },
      },
    ]);
  });

  it('can replace appearance styles for project import without using bootstrap merge semantics', () => {
    useProjectStore.setState({
      appearanceStyles: [
        { id: 'old-style', name: 'Old Style', kind: 'theme', targets: [], appearance: {} },
      ],
    });

    useProjectStore.getState().replaceAppearanceStylesFromFiles([
      { id: 'new-style', name: 'New Style', kind: 'theme', targets: [], appearance: {} },
    ]);

    expect(useProjectStore.getState().appearanceStyles).toEqual([
      { id: 'new-style', name: 'New Style', kind: 'theme', targets: [], appearance: {} },
    ]);
  });

  it('deleting a template also removes generated cards that depend on it', () => {
    const keptTemplate = reconstructMinimalTemplateObject({
      id: 'template-kept',
      name: 'Kept',
    });
    const deletedTemplate = reconstructMinimalTemplateObject({
      id: 'template-deleted',
      name: 'Deleted',
    });

    useProjectStore.setState({
      defaultTemplates: [],
      userTemplates: [keptTemplate, deletedTemplate],
      storedCards: [
        { uniqueId: 'card-kept', templateId: 'template-kept', data: {} },
        { uniqueId: 'card-deleted', templateId: 'template-deleted', data: {} },
      ],
      generatorSelectedTemplateId: 'template-deleted',
      templateEditorSelectedTemplateId: 'template-deleted',
      editingCardUniqueId: 'card-deleted',
      isEditDialogOpen: true,
    });

    useProjectStore.getState().deleteTemplate('template-deleted');

    expect(selectAllTemplates(useProjectStore.getState()).map(t => t.id)).toEqual(['template-kept']);
    expect(useProjectStore.getState().storedCards.map(card => card.uniqueId)).toEqual(['card-kept']);
    expect(useProjectStore.getState().generatorSelectedTemplateId).toBe('template-kept');
    expect(useProjectStore.getState().templateEditorSelectedTemplateId).toBe('template-kept');
    expect(useProjectStore.getState().editingCardUniqueId).toBeNull();
    expect(useProjectStore.getState().isEditDialogOpen).toBe(false);
  });

  it('removes one generated output without clearing the rest', () => {
    useProjectStore.setState({
      storedCards: [
        { uniqueId: 'card-kept', templateId: 'template-kept', data: { cardName: 'Kept' } },
        { uniqueId: 'card-removed', templateId: 'template-kept', data: { cardName: 'Removed' } },
      ],
      editingCardUniqueId: 'card-removed',
      isEditDialogOpen: true,
    });

    useProjectStore.getState().removeGeneratedCard('card-removed');

    expect(useProjectStore.getState().storedCards).toEqual([
      { uniqueId: 'card-kept', templateId: 'template-kept', data: { cardName: 'Kept' } },
    ]);
    expect(useProjectStore.getState().editingCardUniqueId).toBeNull();
    expect(useProjectStore.getState().isEditDialogOpen).toBe(false);
  });

  it('updates default templates in place without creating a user copy', () => {
    const defaultTemplate = reconstructMinimalTemplateObject({
      id: 'default-template',
      name: 'Default',
      templateSource: 'default',
    });

    useProjectStore.setState({
      defaultTemplates: [defaultTemplate],
      userTemplates: [],
      storedCards: [
        { uniqueId: 'card-retargeted', templateId: 'default-template', data: { cardName: 'Updated' } },
      ],
    });

    const savedId = useProjectStore.getState().addOrUpdateTemplate({
      ...defaultTemplate,
      name: 'Default Updated',
      templateSource: 'default',
    }, 'default');

    expect(savedId).toBe('default-template');
    expect(useProjectStore.getState().defaultTemplates).toMatchObject([{ id: 'default-template', name: 'Default Updated', templateSource: 'default' }]);
    expect(useProjectStore.getState().userTemplates).toEqual([]);
    expect(useProjectStore.getState().storedCards).toEqual([
      { uniqueId: 'card-retargeted', templateId: 'default-template', data: { cardName: 'Updated' } },
    ]);
  });

  it('retargets only cards that used the protected source design', () => {
    const personalCopy = reconstructMinimalTemplateObject({ id: 'personal-copy', name: 'Personal copy', templateSource: 'user' });
    useProjectStore.setState({
      userTemplates: [personalCopy],
      storedCards: [
        { uniqueId: 'source-1', templateId: 'protected-source', data: { cardName: 'One' } },
        { uniqueId: 'source-2', templateId: 'protected-source', data: { cardName: 'Two' } },
        { uniqueId: 'other', templateId: 'other-template', data: { cardName: 'Other' } },
      ],
    });

    useProjectStore.getState().retargetGeneratedCardsTemplate('protected-source', 'personal-copy');

    const workingId = useProjectStore.getState().storedCards[0]?.templateId;
    expect(workingId).not.toBe('personal-copy');
    expect(useProjectStore.getState().storedCards.map((card) => card.templateId)).toEqual([
      workingId,
      workingId,
      'other-template',
    ]);
  });

  it('merges bootstrap user templates without replacing browser-local templates', () => {
    const localTemplate = reconstructMinimalTemplateObject({
      id: 'local-template',
      name: 'Local Template',
      templateSource: 'user',
    });

    useProjectStore.setState({
      defaultTemplates: [],
      userTemplates: [localTemplate],
      generatorSelectedTemplateId: 'local-template',
    });

    const importedCount = useProjectStore.getState().mergeUserTemplatesFromFiles([
      {
        id: 'server-template',
        name: 'Server Template',
        templateSource: 'user',
      },
    ]);

    expect(importedCount).toBe(1);
    expect(useProjectStore.getState().userTemplates).toMatchObject([
      { id: 'local-template', name: 'Local Template', templateSource: 'user' },
      { id: 'server-template', name: 'Server Template', templateSource: 'user' },
    ]);
    expect(useProjectStore.getState().generatorSelectedTemplateId).toBe('local-template');
  });

  it('ignores empty bootstrap user template payloads to preserve browser-local templates', () => {
    const localTemplate = reconstructMinimalTemplateObject({
      id: 'local-template',
      name: 'Local Template',
      templateSource: 'user',
    });

    useProjectStore.setState({
      defaultTemplates: [],
      userTemplates: [localTemplate],
      generatorSelectedTemplateId: 'local-template',
    });

    const importedCount = useProjectStore.getState().mergeUserTemplatesFromFiles([]);

    expect(importedCount).toBe(0);
    expect(useProjectStore.getState().userTemplates).toMatchObject([
      { id: 'local-template', name: 'Local Template', templateSource: 'user' },
    ]);
  });

  it('_rehydrateCallback fixes selectedTemplateId if the template no longer exists', () => {
    const template = reconstructMinimalTemplateObject({ id: 'only-template', name: 'Only' });
    useProjectStore.setState({
      defaultTemplates: [template],
      userTemplates: [],
      generatorSelectedTemplateId: 'stale-id-that-no-longer-exists',
    });

    useProjectStore.getState()._rehydrateCallback();

    expect(useProjectStore.getState().generatorSelectedTemplateId).toBe('only-template');
  });

  it('keeps the Studio view constrained to focused authoring tools', () => {
    useProjectStore.getState().setStudioView('generate');

    expect(useProjectStore.getState().studioView).toBe('generate');
  });

  it('creates a neutral Set without inheriting Generator template choices', () => {
    useProjectStore.setState({
      generatorSelectedTemplateId: 'generator-template',
    });

    const setId = useProjectStore.getState().createCardSet('Neutral Set');
    const created = useProjectStore.getState().cardSets.find((set) => set.id === setId);

    expect(created).toEqual(expect.objectContaining({ name: 'Neutral Set' }));
    expect(created && 'frontTemplateId' in created).toBe(false);
    expect(created && 'backingTemplateId' in created).toBe(false);
    expect(useProjectStore.getState().generatorSelectedTemplateId).toBe('generator-template');
  });

  it('keeps Generator template selection independent from the active Set', () => {
    useProjectStore.setState({
      cardSets: [{ id: 'set-a', name: 'Alpha' }],
      activeCardSet: { id: 'set-a', name: 'Alpha' },
    });

    useProjectStore.getState().setGeneratorSelectedTemplateId('generator-template');

    expect(useProjectStore.getState().generatorSelectedTemplateId).toBe('generator-template');
    expect(useProjectStore.getState().activeCardSet).toEqual({ id: 'set-a', name: 'Alpha' });
  });

  it('returns to an empty Desk when the final Set is deleted', () => {
    useProjectStore.setState({
      cardSets: [{ id: 'set-a', name: 'Alpha' }],
      activeCardSet: { id: 'set-a', name: 'Alpha' },
      storedCards: [],
    });

    expect(useProjectStore.getState().deleteCardSet('set-a')).toBe(true);
    expect(useProjectStore.getState().cardSets).toEqual([]);
    expect(useProjectStore.getState().activeCardSet).toBeNull();
  });

  it('deletes a Set that shares a legacy Template and keeps that Template for the other Set', () => {
    const shared = { id: 'shared', name: 'Legacy shared', templateSource: 'user' } as never;
    useProjectStore.setState({
      cardSets: [{ id: 'set-a', name: 'Alpha', templateIds: ['shared'] }, { id: 'set-b', name: 'Beta', templateIds: ['shared'] }],
      activeCardSet: { id: 'set-a', name: 'Alpha', templateIds: ['shared'] },
      storedCards: [],
      userTemplates: [shared],
    });

    expect(useProjectStore.getState().deleteCardSet('set-a')).toBe(true);
    expect(useProjectStore.getState().cardSets.map((set) => set.id)).toEqual(['set-b']);
    expect(useProjectStore.getState().userTemplates.map((template) => template.id)).toEqual(['shared']);
  });

  it('updates PDF options without resetting other authored output choices', () => {
    useProjectStore.getState().setPdfOptions({ duplexLayout: 'same-page' });

    expect(useProjectStore.getState().pdfDuplexLayout).toBe('same-page');

    useProjectStore.getState().setPdfOptions({ margin: 8 });

    expect(useProjectStore.getState().pdfMarginMm).toBe(8);
    expect(useProjectStore.getState().pdfDuplexLayout).toBe('same-page');
  });

  it('renames one set without changing the selected work and keeps card ownership aligned', () => {
    useProjectStore.setState({
      cardSets: [
        { id: 'set-a', name: 'Alpha' },
        { id: 'set-b', name: 'Beta' },
      ],
      activeCardSet: { id: 'set-a', name: 'Alpha' },
      storedCards: [{ uniqueId: 'card-b', templateId: 'template', setId: 'set-b', setName: 'Beta', data: {} }],
    });

    expect(useProjectStore.getState().renameCardSet('set-b', 'Beta revised')).toBe(true);
    expect(useProjectStore.getState().activeCardSet?.name).toBe('Alpha');
    expect(useProjectStore.getState().cardSets.find((set) => set.id === 'set-b')?.name).toBe('Beta revised');
    expect(useProjectStore.getState().storedCards[0]?.setName).toBe('Beta revised');
  });

  it('duplicates a set and its cards as independently owned work', () => {
    useProjectStore.setState({
      userTemplates: [reconstructMinimalTemplateObject({ id: 'template', name: 'Template', templateSource: 'user' })],
      cardSets: [{
        id: 'set-a',
        name: 'Alpha',
        organization: {
          arrangement: 'manual',
          groupBy: 'tag',
          sort: 'manual',
          tags: [{ id: 'tag-a', label: 'Heroes' }],
          positions: { 'card-a': { x: 24, y: 36 } },
        },
      }],
      activeCardSet: {
        id: 'set-a',
        name: 'Alpha',
        organization: {
          arrangement: 'manual',
          groupBy: 'tag',
          sort: 'manual',
          tags: [{ id: 'tag-a', label: 'Heroes' }],
          positions: { 'card-a': { x: 24, y: 36 } },
        },
      },
      storedCards: [{
        uniqueId: 'card-a',
        templateId: 'template',
        setId: 'set-a',
        setName: 'Alpha',
        data: { title: 'One' },
        tagIds: ['tag-a'],
      }],
    });

    const duplicateId = useProjectStore.getState().duplicateCardSet('set-a');
    const next = useProjectStore.getState();
    expect(duplicateId).toBeTruthy();
    expect(next.activeCardSet?.id).toBe(duplicateId);
    expect(next.cardSets.find((set) => set.id === duplicateId)?.name).toBe('Alpha copy');
    expect(next.storedCards).toHaveLength(2);
    expect(next.storedCards.find((card) => card.setId === duplicateId)).toMatchObject({
      setName: 'Alpha copy',
      data: { title: 'One' },
    });
    expect(next.storedCards[1]?.uniqueId).not.toBe('card-a');
    const copiedSet = next.cardSets.find((set) => set.id === duplicateId);
    const copiedCard = next.storedCards.find((card) => card.setId === duplicateId);
    expect(copiedSet?.organization?.tags[0]?.id).not.toBe('tag-a');
    expect(copiedCard?.tagIds).toEqual([copiedSet?.organization?.tags[0]?.id]);
    expect(copiedSet?.organization?.positions).toEqual({
      [copiedCard!.uniqueId]: { x: 24, y: 36 },
    });
  });

  it('deletes a non-final set with its cards and moves selection to surviving work', () => {
    useProjectStore.setState({
      cardSets: [
        { id: 'set-a', name: 'Alpha' },
        { id: 'set-b', name: 'Beta' },
      ],
      activeCardSet: { id: 'set-b', name: 'Beta' },
      storedCards: [
        { uniqueId: 'card-a', templateId: 'template', setId: 'set-a', setName: 'Alpha', data: {} },
        { uniqueId: 'card-b', templateId: 'template', setId: 'set-b', setName: 'Beta', data: {} },
      ],
    });

    expect(useProjectStore.getState().deleteCardSet('set-b')).toBe(true);
    expect(useProjectStore.getState().cardSets.map((set) => set.id)).toEqual(['set-a']);
    expect(useProjectStore.getState().activeCardSet?.id).toBe('set-a');
    expect(useProjectStore.getState().storedCards.map((card) => card.uniqueId)).toEqual(['card-a']);
    expect(useProjectStore.getState().deleteCardSet('set-a')).toBe(true);
    expect(useProjectStore.getState().cardSets).toEqual([]);
    expect(useProjectStore.getState().activeCardSet).toBeNull();
  });
});

describe('persisted Generator selection migration', () => {
  it('preserves v3 selections and removes the retired editor key from new Project writes', async () => {
    setProjectPersistenceScope('account:editor-pref-migration');
    await clearEditorPreferenceStorage();
    const options = useProjectStore.persist.getOptions();
    const migrated = await options.migrate!({
      singleCardGeneratorSelectedTemplateId: 'authored-front',
      singleCardGeneratorSelectedBackingTemplateId: 'authored-back',
      studioView: 'generate',
      richTextHighlightColor: '#12abef',
    }, 3);
    expect(migrated).toMatchObject({ generatorSelectedTemplateId: 'authored-front', generatorSelectedBackingTemplateId: 'authored-back', studioView: 'generate' });
    expect(migrated).not.toHaveProperty('singleCardGeneratorSelectedTemplateId');
    expect(migrated).not.toHaveProperty('singleCardGeneratorSelectedBackingTemplateId');
    expect(migrated).not.toHaveProperty('richTextHighlightColor');
    useProjectStore.setState(migrated);
    const serialized = options.partialize!(useProjectStore.getState());
    expect(serialized).toMatchObject({ generatorSelectedTemplateId: 'authored-front', generatorSelectedBackingTemplateId: 'authored-back' });
    expect(serialized).not.toHaveProperty('singleCardGeneratorSelectedTemplateId');
    expect(serialized).not.toHaveProperty('singleCardGeneratorSelectedBackingTemplateId');
    expect(serialized).not.toHaveProperty('richTextHighlightColor');
    expect(options.version).toBe(9);
  });

  it('keeps editor preferences isolated by persistence scope', async () => {
    setProjectPersistenceScope('account:editor-a');
    await clearEditorPreferenceStorage();
    const raw = createBrowserKeyValueStorage('project-preferences');
    await raw.setItem('editor-preferences:v1:account:editor-a', '{unreadable');
    await expect(readEditorPreferenceStorage()).rejects.toThrow('could not be read');
    await expect(raw.getItem('editor-preferences:v1:account:editor-a')).resolves.toBe('{unreadable');
    await writeProjectPreference('editor-preferences:v1:account:editor-a', { richTextHighlightColor: '#123456' });
    await expect(readEditorPreferenceStorage()).resolves.toEqual({
      richTextHighlightColor: '#123456', googleDriveAutosaveEnabled: false, googleDriveAutosaveDelaySeconds: null,
      updateNotificationsEnabled: true, automaticUpdateChecks: true, updateCheckIntervalSeconds: 900, motionPreference: 'system',
    });
    await writeEditorPreferenceStorage({ richTextHighlightColor: '#123456', googleDriveAutosaveEnabled: true, googleDriveAutosaveDelaySeconds: 30,
      updateNotificationsEnabled: false, automaticUpdateChecks: false, updateCheckIntervalSeconds: 300, motionPreference: 'snappy' });

    setProjectPersistenceScope('account:editor-b');
    await clearEditorPreferenceStorage();
    await expect(readEditorPreferenceStorage()).resolves.toBeNull();

    setProjectPersistenceScope('account:editor-a');
    await expect(readEditorPreferenceStorage()).resolves.toEqual({
      richTextHighlightColor: '#123456', googleDriveAutosaveEnabled: true, googleDriveAutosaveDelaySeconds: 30,
      updateNotificationsEnabled: false, automaticUpdateChecks: false, updateCheckIntervalSeconds: 300, motionPreference: 'snappy',
    });
  });

  it('keeps personal notification acknowledgements scoped and separate from authored work', async () => {
    const raw = createBrowserKeyValueStorage('project-preferences');
    const scope = 'account:notice-receipts' as const;
    const key = 'update-notice-receipts:v1:account:notice-receipts';
    await raw.removeItem(key);
    const first = updateNoticeKey('set-a', 'template-a', 'source', 'revision-a', 'a'.repeat(64));
    const second = updateNoticeKey('set-a', 'template-a', 'source', 'revision-b', 'b'.repeat(64));
    const before = structuredClone(useProjectStore.getState().cardSets);
    await Promise.all([
      writeUpdateNoticeAcknowledgement(scope, [first], 'dismissed'),
      writeUpdateNoticeAcknowledgement(scope, [second], 'read'),
    ]);
    await writeUpdateNoticeAcknowledgement(scope, [first], 'read');
    await expect(readUpdateNoticeReceipts(scope)).resolves.toEqual({ [first]: 'dismissed', [second]: 'read' });
    await expect(readUpdateNoticeReceipts('account:unrelated-notice-scope')).resolves.toEqual({});
    expect(useProjectStore.getState().cardSets).toEqual(before);
    await raw.setItem(key, '{unreadable');
    await expect(readUpdateNoticeReceipts(scope)).rejects.toThrow('could not be read');
    await expect(writeUpdateNoticeAcknowledgement(scope, [first], 'read')).rejects.toThrow();
    await expect(raw.getItem(key)).resolves.toBe('{unreadable');
  });

  it('retains older Studio-tab migration and explicit cleared current selections', async () => {
    const migrated = await useProjectStore.persist.getOptions().migrate!({
      activeTab: 'template',
      generatorSelectedTemplateId: null,
      generatorSelectedBackingTemplateId: null,
      singleCardGeneratorSelectedTemplateId: 'old-front',
      singleCardGeneratorSelectedBackingTemplateId: 'old-back',
    }, 1);
    expect(migrated).toMatchObject({ generatorSelectedTemplateId: null, generatorSelectedBackingTemplateId: null, studioView: 'template' });
    expect(migrated).not.toHaveProperty('activeTab');
  });
});
