import { fromJsonSchema } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'mcp-handler';

import { observeMcpToolExecution } from '@/features/mcp-usage/server';
import {
  PERSONAL_LIBRARY_ROLES,
  type PersonalLibraryRole,
} from '@/features/personal-library/model';
import { listPersonalLibraryItems } from '@/features/personal-library/server/personalLibraryStore';
import { getGoogleDriveProject, listGoogleDriveProjects } from '@/features/project/server';
import type { StudioAgentAccess } from './studioAgentAccess';
import {
  LIBRARY_FIND_KINDS,
  LIBRARY_FIND_SOURCES,
  LIBRARY_VISIBILITY_NOTE,
  catalogItemMatchesRole,
  catalogItems,
  driveProjectItems,
  failedSourceReport,
  normalizeQuery,
  notConnectedDriveReport,
  parseWorkId,
  personalAssetItems,
  projectContentItems,
  searchedSourceReport,
  sortLibraryItems,
  workingCopyItems,
  type LibraryFindItem,
  type LibraryFindKind,
  type LibraryFindSource,
  type LibraryItemSource,
  type LibrarySourceReport,
} from './libraryFinder';
import { StudioDocumentStoreError } from './StudioDocumentStoreError';
import { getStudioDocumentRetentionHours } from './studioDocumentAccess';
import { getStudioDocument, listStudioDocuments } from './studioDocumentStore';
import { searchStudioCreationLibrary } from './studioCreationLibrary';

type RegistrationCallback = Parameters<typeof createMcpHandler>[0];
type McpRegistrationServer = Parameters<RegistrationCallback>[0];
type ToolErrorResult = {
  isError: boolean;
  content: Array<{ type: 'text'; text: string }>;
  _meta?: Record<string, unknown>;
};

export interface FindInLibraryInput {
  query?: string;
  kind?: LibraryFindKind;
  inSet?: string;
  role?: PersonalLibraryRole;
  source?: LibraryFindSource;
  limit?: number;
  cursor?: string;
}

const itemSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'kind', 'name', 'source', 'role', 'workId', 'parentId', 'modifiedAt', 'detail', 'revision', 'openWith'],
  properties: {
    id: { type: 'string' },
    kind: { type: 'string', enum: LIBRARY_FIND_KINDS.filter((kind) => kind !== 'any') },
    name: { type: 'string' },
    source: { type: 'string', enum: LIBRARY_FIND_SOURCES.filter((source) => source !== 'any') },
    role: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    workId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    parentId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    modifiedAt: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    detail: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    revision: {
      anyOf: [{ type: 'null' }, {
        type: 'object',
        additionalProperties: false,
        properties: {
          documentRevision: { type: 'integer' },
          provider: { type: 'string' },
          providerRevision: { type: 'string' },
          projectRevision: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
      }],
    },
    openWith: {
      anyOf: [{ type: 'null' }, {
        type: 'object',
        additionalProperties: false,
        required: ['tool', 'id'],
        properties: { tool: { type: 'string' }, id: { type: 'string' } },
      }],
    },
  },
} as const;

export const findInLibraryInputSchema = fromJsonSchema<FindInLibraryInput>({
  type: 'object',
  additionalProperties: false,
  properties: {
    query: { type: 'string', maxLength: 160, description: 'Case-insensitive text to match against names. Omit to browse recent work.' },
    kind: {
      type: 'string',
      enum: [...LIBRARY_FIND_KINDS],
      description: 'Defaults to any. project = a saved CardForge project or AI working copy; set, card and template are found inside a project (pass inSet); asset = artwork, frame, texture, divider, icon, font or reference; template and asset also match the shared catalog.',
    },
    inSet: { type: 'string', maxLength: 300, description: 'A project id returned by an earlier find_in_library (copy:… or drive:…). Lists the Sets, Templates and cards inside it, filtered by query and kind.' },
    role: { type: 'string', enum: [...PERSONAL_LIBRARY_ROLES], description: 'Optional asset role filter.' },
    source: { type: 'string', enum: [...LIBRARY_FIND_SOURCES], description: 'account = AI working copies; drive = connected Google Drive projects and artwork; catalog = shared CardForge catalog. Defaults to any.' },
    limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Items per page. Defaults to 20.' },
    cursor: { type: 'string', maxLength: 20, description: 'next cursor from the previous result.' },
  },
});

export const findInLibraryOutputSchema = fromJsonSchema<Record<string, unknown>>({
  type: 'object',
  additionalProperties: false,
  required: ['query', 'total', 'items', 'nextCursor', 'sources', 'visibilityNote', 'notes'],
  properties: {
    query: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    total: { type: 'integer', minimum: 0 },
    items: { type: 'array', items: itemSchema },
    nextCursor: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    sources: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['source', 'status', 'scope', 'count', 'nextAction'],
        properties: {
          source: { type: 'string', enum: ['account', 'drive', 'catalog'] },
          status: { type: 'string', enum: ['searched', 'not_connected', 'unavailable', 'authentication_required', 'not_permitted', 'not_searched'] },
          scope: { type: 'string' },
          count: { type: 'integer', minimum: 0 },
          nextAction: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        },
      },
    },
    visibilityNote: { type: 'string' },
    notes: { type: 'array', items: { type: 'string' } },
  },
});

const withOpenWith = (item: LibraryFindItem) => ({
  ...item,
  openWith: item.workId ? { tool: 'open_work', id: item.workId } : null,
});

const wants = (source: LibraryFindSource, candidate: LibraryItemSource) => source === 'any' || source === candidate;

export const findInLibrary = async ({
  access,
  input,
}: {
  access: StudioAgentAccess;
  input: FindInLibraryInput;
}) => {
  const query = normalizeQuery(input.query);
  const kind = input.kind ?? 'any';
  const source = input.source ?? 'any';
  const limit = Math.min(50, Math.max(1, input.limit ?? 20));
  const offset = Math.max(0, Number.parseInt(input.cursor ?? '0', 10) || 0);
  const signedIn = access.entitlement.isSignedIn && access.entitlement.accountUserId;
  const accountUserId = access.entitlement.accountUserId;
  const notes: string[] = [];
  const reports: LibrarySourceReport[] = [];
  let found: LibraryFindItem[] = [];

  if (input.inSet) {
    const parsed = parseWorkId(input.inSet);
    if (!parsed) throw new StudioDocumentStoreError('inSet must be a project id from find_in_library (copy:… or drive:…).', 400);
    if (!signedIn || !accountUserId) throw new StudioDocumentStoreError('A linked CardForge account is required to search inside a project.', 401);
    if (parsed.source === 'account') {
      const document = await getStudioDocument(access.user.id, parsed.documentId, await getStudioDocumentRetentionHours(access.entitlement));
      found = projectContentItems({ document: document.document, workId: input.inSet, source: 'account', modifiedAt: document.updatedAt, query, kind });
      reports.push(searchedSourceReport('account', found.length));
    } else {
      const project = await getGoogleDriveProject({ ownerUserId: accountUserId, fileId: parsed.fileId });
      found = projectContentItems({ document: project.document, workId: input.inSet, source: 'drive', modifiedAt: project.summary.modifiedAt, query, kind });
      reports.push(searchedSourceReport('drive', found.length));
    }
  } else {
    if (kind === 'set' || kind === 'card') {
      notes.push('Sets and cards live inside projects. These results are matching projects; pass one project id as inSet to list the Sets, cards and Templates inside it.');
    }
    const projectKinds = kind === 'any' || kind === 'project' || kind === 'set' || kind === 'card' || kind === 'template';
    const assetKinds = (kind === 'any' || kind === 'asset');
    const catalogKinds = kind === 'any' || kind === 'asset' || kind === 'template';

    if (wants(source, 'account') && projectKinds) {
      try {
        if (!signedIn) throw new StudioDocumentStoreError('A linked CardForge account is required to search working copies.', 401);
        const documents = await listStudioDocuments(access.user.id, await getStudioDocumentRetentionHours(access.entitlement));
        const items = workingCopyItems(documents, query);
        found.push(...items);
        reports.push(searchedSourceReport('account', items.length));
      } catch (error) {
        reports.push(failedSourceReport('account', error));
      }
    }

    if (wants(source, 'drive') && (projectKinds || assetKinds)) {
      try {
        if (!signedIn || !accountUserId) throw new StudioDocumentStoreError('A linked CardForge account is required to search connected storage.', 401);
        const items: LibraryFindItem[] = [];
        let notConnected: LibrarySourceReport | null = null;
        if (projectKinds && !input.role) {
          const projects = await listGoogleDriveProjects(accountUserId);
          if (!projects.connection.connected) notConnected = notConnectedDriveReport(projects.connection.configured);
          else items.push(...driveProjectItems(projects.projects, query));
        }
        if (assetKinds) {
          const library = await listPersonalLibraryItems(accountUserId);
          items.push(...personalAssetItems(library.items, query, input.role));
        }
        found.push(...items);
        reports.push(notConnected && items.length === 0 ? notConnected : searchedSourceReport('drive', items.length));
      } catch (error) {
        reports.push(failedSourceReport('drive', error));
      }
    }

    if (wants(source, 'catalog') && catalogKinds) {
      try {
        const catalog = await searchStudioCreationLibrary({
          query: input.query ?? '',
          kinds: kind === 'template' ? ['template'] : undefined,
          limit: 50,
        });
        const items = catalogItems(catalog.filter((item) => (
          catalogItemMatchesRole(item, input.role) && (kind === 'any' || (kind === 'template') === (item.kind === 'template'))
        )));
        found.push(...items);
        reports.push(searchedSourceReport('catalog', items.length));
      } catch (error) {
        reports.push(failedSourceReport('catalog', error));
      }
    }
  }

  const sorted = sortLibraryItems(found);
  const page = sorted.slice(offset, offset + limit).map(withOpenWith);
  const nextCursor = offset + limit < sorted.length ? String(offset + limit) : null;
  return {
    query,
    total: sorted.length,
    items: page,
    nextCursor,
    sources: reports,
    visibilityNote: LIBRARY_VISIBILITY_NOTE,
    notes,
  };
};

export const registerFindInLibraryTool = ({
  server,
  getReadAccess,
  toolError,
}: {
  server: McpRegistrationServer;
  getReadAccess: () => Promise<StudioAgentAccess>;
  toolError: (error: unknown) => ToolErrorResult;
}) => {
  server.registerTool(
    'find_in_library',
    {
      title: 'Find work and assets in the CardForge library',
      description: 'One search for everything CardForge can see: saved projects and Sets in connected Google Drive, AI working copies, artwork and fonts you authorized, and the shared CardForge catalog. Returns metadata only, with per-source status so a source that is not connected or unreachable is never mistaken for an empty one. It cannot see Sets that exist only in the browser or a local folder. Pass a project id as inSet to list the Sets, cards and Templates inside it.',
      inputSchema: findInLibraryInputSchema,
      outputSchema: findInLibraryOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (input) => {
      try {
        const access = await getReadAccess();
        return await observeMcpToolExecution({
          ownerUserId: access.user.id,
          toolName: 'find_in_library',
          input,
          execute: async () => {
            const structuredContent = await findInLibrary({ access, input });
            const unsearched = structuredContent.sources.filter((report) => report.status !== 'searched');
            return {
              content: [{
                type: 'text' as const,
                text: `Found ${structuredContent.total} item${structuredContent.total === 1 ? '' : 's'} across ${structuredContent.sources.length} source${structuredContent.sources.length === 1 ? '' : 's'}.`
                  + (unsearched.length ? ` Not fully searched: ${unsearched.map((report) => `${report.source} (${report.status})`).join(', ')}.` : '')
                  + ` ${LIBRARY_VISIBILITY_NOTE}`,
              }],
              structuredContent,
            };
          },
        });
      } catch (error) {
        return toolError(error);
      }
    },
  );
};
