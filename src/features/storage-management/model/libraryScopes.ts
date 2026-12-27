/** Places down the side of the Library. Ids stay stable for links; labels follow the glossary. */
export type LibraryScope = 'personal' | 'published' | 'pipeline' | 'uploads' | 'campaigns' | 'recent' | 'trash';
export type LibraryDensity = 'gallery' | 'list' | 'expanded';

export interface LibraryScopeDefinition {
  id: LibraryScope;
  label: string;
  description: string;
  owner: string;
}

export interface LibraryScopeViewer {
  contributor: boolean;
  campaigns: boolean;
  owner: boolean;
}

export interface LibraryScopeStatus {
  kind: 'loading' | 'unavailable' | 'partial' | 'empty' | 'ready';
  label: string;
}

const LIBRARY_SCOPE_DEFINITIONS: readonly LibraryScopeDefinition[] = [
  {
    id: 'personal',
    label: 'My work',
    description: 'Your Sets, reusable Templates and drafts, wherever they are saved.',
    owner: 'Everything you own',
  },
  {
    id: 'pipeline',
    label: 'Shared',
    description: 'Templates, Sets, artwork and other work people published that you can start from.',
    owner: 'From the Pipeline',
  },
  {
    id: 'published',
    label: 'Published',
    description: 'Your own work that is published through the Pipeline.',
    owner: 'Your published work',
  },
  {
    id: 'uploads',
    label: 'Uploads',
    description: 'Artwork and fonts you added, ready to use in any Set.',
    owner: 'Artwork and fonts',
  },
  {
    id: 'campaigns',
    label: 'Campaigns',
    description: 'Campaign packages, coordinated variants, and reusable campaign media available to your granted role.',
    owner: 'Marketing workspace',
  },
  {
    id: 'recent',
    label: 'Recent',
    description: 'Sets you opened lately in this browser, newest first.',
    owner: 'Opened lately',
  },
  {
    id: 'trash',
    label: 'Trash',
    description: 'Things you can still restore.',
    owner: 'Recoverable for a while',
  },
];

/** My work and Uploads are both views of the work you own. */
export const isOwnedWorkScope = (scope: LibraryScope): boolean => scope === 'personal' || scope === 'uploads';

export const getLibraryScopeDefinitions = (
  viewer: LibraryScopeViewer,
): LibraryScopeDefinition[] => LIBRARY_SCOPE_DEFINITIONS.filter((scope) => (
  (scope.id !== 'published' || viewer.contributor || viewer.owner)
  && (scope.id !== 'campaigns' || viewer.campaigns || viewer.owner)
));

export const resolveLibraryScopeForViewer = (
  scope: LibraryScope,
  viewer: LibraryScopeViewer,
): LibraryScope => (
  scope === 'published' && !viewer.contributor && !viewer.owner
    ? 'pipeline'
    : scope === 'campaigns' && !viewer.campaigns && !viewer.owner
      ? 'personal'
      : scope
);

export const shouldLoadLibraryPipelineProgram = (
  scope: LibraryScope,
  pipelineEnabled: boolean,
): boolean => pipelineEnabled && (scope === 'pipeline' || scope === 'published');

export const getLibraryScopeStatus = ({
  loading,
  itemCount,
  failure,
}: {
  loading: boolean;
  itemCount: number;
  failure: string | null;
}): LibraryScopeStatus => {
  if (loading) return { kind: 'loading', label: 'Loading' };
  if (failure) return itemCount > 0
    ? { kind: 'partial', label: 'Some sources unavailable' }
    : { kind: 'unavailable', label: 'Unavailable' };
  if (itemCount === 0) return { kind: 'empty', label: 'Empty' };
  return { kind: 'ready', label: `${itemCount} object${itemCount === 1 ? '' : 's'}` };
};
