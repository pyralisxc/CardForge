import { describe, expect, it } from 'vitest';

import {
  driveProjectItems,
  failedSourceReport,
  notConnectedDriveReport,
  parseWorkId,
  projectContentItems,
  workingCopyItems,
} from '@/features/studio-documents/server/libraryFinder';
import { StudioDocumentStoreError } from '@/features/studio-documents/server/StudioDocumentStoreError';
import type { ProjectDocumentV1 } from '@/features/project/server';
import type { StudioDocumentSummary } from '@/features/studio-documents/model';

const document = {
  version: 1,
  userTemplates: [{ id: 't1', name: 'Goblin Frame' }],
  cardSets: [{ id: 's1', name: 'Goblin Set' }, { id: 's2', name: 'Elves' }],
  storedCards: [
    { uniqueId: 'c1', templateId: 't1', setId: 's1', data: { cardName: 'Goblin King' } },
    { uniqueId: 'c2', templateId: 't1', setId: 's2', data: { cardName: 'Archer', rules_text: 'Shoots goblins' } },
  ],
} as unknown as ProjectDocumentV1;

describe('find_in_library engine', () => {
  it('parses working copy and Drive ids and rejects others', () => {
    expect(parseWorkId('copy:abc')).toEqual({ source: 'account', documentId: 'abc' });
    expect(parseWorkId('drive:xyz')).toEqual({ source: 'drive', fileId: 'xyz' });
    expect(parseWorkId('catalog:font:a')).toBeNull();
  });

  it('lists Sets, Templates and cards inside a project and filters by kind and query', () => {
    const all = projectContentItems({ document, workId: 'copy:d', source: 'account', modifiedAt: null, query: 'goblin', kind: 'any' });
    expect(all.map((item) => item.id).sort()).toEqual(['card:copy:d:c1', 'card:copy:d:c2', 'set:copy:d:s1', 'template:copy:d:t1']);
    const cards = projectContentItems({ document, workId: 'copy:d', source: 'account', modifiedAt: null, query: null, kind: 'card' });
    expect(cards.every((item) => item.kind === 'card' && item.workId === 'copy:d')).toBe(true);
    expect(cards.find((item) => item.id.endsWith('c2'))?.detail).toBe('In Set “Elves”');
  });

  it('maps working copies and Drive projects to openable project items', () => {
    const copies = workingCopyItems([{ id: 'd1', title: 'Dragons', revision: 3, updatedAt: '2026-12-10', expiresAt: '2026-12-11' } as StudioDocumentSummary], 'drag');
    expect(copies[0]).toMatchObject({ id: 'copy:d1', kind: 'project', source: 'account', revision: { documentRevision: 3 } });
    expect(workingCopyItems([], null)).toEqual([]);
    const drive = driveProjectItems([{ provider: 'google-drive', fileId: 'f1', name: 'Orcs', providerRevision: 'head:x', projectRevision: null, modifiedAt: '2026-12-09' }], 'zzz');
    expect(drive).toEqual([]);
  });

  it('reports failures and disconnected Drive instead of empty results', () => {
    expect(failedSourceReport('drive', new StudioDocumentStoreError('nope', 401)).status).toBe('authentication_required');
    expect(failedSourceReport('drive', new StudioDocumentStoreError('down', 503)).status).toBe('unavailable');
    expect(notConnectedDriveReport(true)).toMatchObject({ status: 'not_connected', count: 0 });
    expect(notConnectedDriveReport(true).nextAction).toContain('Library > Locations');
  });
});
