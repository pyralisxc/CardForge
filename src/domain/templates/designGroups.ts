import type { TCGCardTemplate } from './types';

export interface DesignPickerGroup {
  setId: string;
  setName: string;
  templates: TCGCardTemplate[];
}

/**
 * Splits a picker's user Templates into the Designs that belong to one Set and
 * the reusable ones that belong to none. A Set's Design shows under its Set's
 * name, the open Design's Set first, so it never reads as a loose Template.
 */
export const groupDesignsBySet = (
  templates: readonly TCGCardTemplate[],
  owners: ReadonlyMap<string, ReadonlySet<string>>,
  setNames: ReadonlyMap<string, string>,
  currentTemplateId: string | null | undefined,
): { groups: DesignPickerGroup[]; reusable: TCGCardTemplate[] } => {
  const bySet = new Map<string, TCGCardTemplate[]>();
  const reusable: TCGCardTemplate[] = [];
  for (const template of templates) {
    const sets = template.id && template.templateSource !== 'default' ? owners.get(template.id) : undefined;
    const setId = sets?.size === 1 ? sets.values().next().value : undefined;
    if (!setId || !setNames.has(setId)) { reusable.push(template); continue; }
    bySet.set(setId, [...(bySet.get(setId) ?? []), template]);
  }
  const currentSets = currentTemplateId ? owners.get(currentTemplateId) : undefined;
  const currentSetId = currentSets?.size === 1 ? currentSets.values().next().value : undefined;
  const groups = [...bySet.entries()].map(([setId, grouped]) => ({ setId, setName: setNames.get(setId)!, templates: grouped }))
    .toSorted((left, right) => Number(right.setId === currentSetId) - Number(left.setId === currentSetId) || left.setName.localeCompare(right.setName));
  return { groups, reusable };
};
