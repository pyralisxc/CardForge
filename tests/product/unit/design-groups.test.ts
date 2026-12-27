import { describe, expect, it } from 'vitest';

import { groupDesignsBySet, type TCGCardTemplate } from '@/domain/templates';

const template = (id: string, name = id): TCGCardTemplate => ({ id, name, templateSource: 'user' } as TCGCardTemplate);

describe('Design pickers', () => {
  it('show each Set\'s Design under its Set, the open one first, and keep reusable Templates loose', () => {
    const owners = new Map([['a-front', new Set(['set-a'])], ['b-front', new Set(['set-b'])], ['shared', new Set(['set-a', 'set-b'])]]);
    const names = new Map([['set-a', 'Alpha'], ['set-b', 'Beta']]);
    const result = groupDesignsBySet([template('a-front'), template('b-front'), template('reusable'), template('shared')], owners, names, 'b-front');
    expect(result.groups.map((group) => [group.setName, group.templates.map((entry) => entry.id)])).toEqual([['Beta', ['b-front']], ['Alpha', ['a-front']]]);
    expect(result.reusable.map((entry) => entry.id)).toEqual(['reusable', 'shared']);
  });
});
