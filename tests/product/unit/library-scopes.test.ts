import { describe, expect, it } from 'vitest';

import {
  getLibraryScopeDefinitions,
  getLibraryScopeStatus,
  resolveLibraryScopeForViewer,
  shouldLoadLibraryPipelineProgram,
  type LibraryScope,
} from '@/features/storage-management/model/libraryScopes';

describe('Library scopes', () => {
  it('shows Published and Campaigns only to the roles that have them', () => {
    expect(getLibraryScopeDefinitions({ contributor: false, campaigns: false, owner: false }).map((scope) => scope.id))
      .toEqual(['personal', 'pipeline', 'uploads', 'recent', 'trash']);
    expect(getLibraryScopeDefinitions({ contributor: true, campaigns: true, owner: false }).map((scope) => scope.id))
      .toEqual(['personal', 'pipeline', 'published', 'uploads', 'campaigns', 'recent', 'trash']);
    expect(getLibraryScopeDefinitions({ contributor: false, campaigns: false, owner: true }).map((scope) => scope.id))
      .toEqual(['personal', 'pipeline', 'published', 'uploads', 'campaigns', 'recent', 'trash']);
  });

  it('returns a downgraded same-session viewer to Personal immediately', () => {
    expect(resolveLibraryScopeForViewer('pipeline', { contributor: true, campaigns: true, owner: false })).toBe('pipeline');
    expect(resolveLibraryScopeForViewer('pipeline', { contributor: false, campaigns: false, owner: false })).toBe('pipeline');
    expect(resolveLibraryScopeForViewer('pipeline', { contributor: false, campaigns: false, owner: true })).toBe('pipeline');
    expect(resolveLibraryScopeForViewer('published', { contributor: false, campaigns: false, owner: false })).toBe('pipeline');
    expect(resolveLibraryScopeForViewer('campaigns', { contributor: true, campaigns: false, owner: false })).toBe('personal');
  });

  it('loads contributor lineage data for both Pipeline and Published', () => {
    expect(shouldLoadLibraryPipelineProgram('personal', true)).toBe(false);
    expect(shouldLoadLibraryPipelineProgram('pipeline', true)).toBe(true);
    expect(shouldLoadLibraryPipelineProgram('published', true)).toBe(true);
    expect(shouldLoadLibraryPipelineProgram('published', false)).toBe(false);
  });

  it('reports loading, unavailable, empty, and ready without flattening boundaries', () => {
    const statuses: Array<[LibraryScope, ReturnType<typeof getLibraryScopeStatus>['kind']]> = [
      ['personal', getLibraryScopeStatus({ loading: true, itemCount: 0, failure: null }).kind],
      ['published', getLibraryScopeStatus({ loading: false, itemCount: 0, failure: 'Catalog unavailable' }).kind],
      ['pipeline', getLibraryScopeStatus({ loading: false, itemCount: 0, failure: null }).kind],
      ['personal', getLibraryScopeStatus({ loading: false, itemCount: 3, failure: null }).kind],
    ];
    expect(statuses).toEqual([
      ['personal', 'loading'],
      ['published', 'unavailable'],
      ['pipeline', 'empty'],
      ['personal', 'ready'],
    ]);
  });

  it('keeps available objects distinct from a failed source, even while filtered out', () => {
    expect(getLibraryScopeStatus({ loading: false, itemCount: 5, failure: 'Google Drive authorization expired' }))
      .toEqual({ kind: 'partial', label: 'Some sources unavailable' });
    expect(getLibraryScopeStatus({ loading: false, itemCount: 0, failure: 'Google Drive authorization expired' }))
      .toEqual({ kind: 'unavailable', label: 'Unavailable' });
  });
});
