import { fromJsonSchema } from '@modelcontextprotocol/server';
import { createMcpHandler } from 'mcp-handler';

import { observeMcpToolExecution } from '@/features/mcp-usage/server';
import { getPersonalLibraryItem } from '@/features/personal-library/server';
import { GOOGLE_DRIVE_PROJECT_PROVIDER } from '@/features/project/server';
import type { StudioAgentAccess } from './studioAgentAccess';
import { parseWorkId } from './libraryFinder';
import { checkoutConnectedProjectForAgent, commitAgentWorkingProjectToSource } from './mcpProjectSourceBridge';
import { StudioDocumentStoreError } from './StudioDocumentStoreError';
import { getStudioDocumentRetentionHours } from './studioDocumentAccess';
import { getStudioDocument } from './studioDocumentStore';
import { searchStudioCreationLibrary, type StudioCreationLibraryKind } from './studioCreationLibrary';

type RegistrationCallback = Parameters<typeof createMcpHandler>[0];
type McpRegistrationServer = Parameters<RegistrationCallback>[0];
type ToolErrorResult = { isError: boolean; content: Array<{ type: 'text'; text: string }>; _meta?: Record<string, unknown> };

interface OpenWorkInput { id: string; expectedProviderRevision?: string; expectedProjectRevision?: string }
interface SaveWorkInput { documentId: string; expectedDocumentRevision: number; expectedProviderRevision?: string; expectedProjectRevision?: string }

const providerRevision = { type: 'string', pattern: '^head:[a-f0-9]{64}$', description: 'Exact providerRevision from find_in_library.' } as const;
const projectRevision = { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'Exact projectRevision from find_in_library.' } as const;
const nullable = (schema: object) => ({ anyOf: [schema, { type: 'null' }] });

export const openWorkInputSchema = fromJsonSchema<OpenWorkInput>({
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string', minLength: 3, maxLength: 400, description: 'An id returned by find_in_library: copy:…, drive:…, a set/card/template id inside one of those, or a read-only asset:/catalog: id.' },
    expectedProviderRevision: providerRevision,
    expectedProjectRevision: projectRevision,
  },
});

export const saveWorkInputSchema = fromJsonSchema<SaveWorkInput>({
  type: 'object',
  additionalProperties: false,
  required: ['documentId', 'expectedDocumentRevision'],
  properties: {
    documentId: { type: 'string', format: 'uuid', description: 'The working document id returned by open_work.' },
    expectedDocumentRevision: { type: 'integer', minimum: 1, description: 'Exact current working-document revision.' },
    expectedProviderRevision: providerRevision,
    expectedProjectRevision: projectRevision,
  },
});

const sourceSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['provider', 'projectId', 'name', 'providerRevision', 'projectRevision'],
  properties: {
    provider: { type: 'string' }, projectId: { type: 'string' }, name: { type: 'string' },
    providerRevision: { type: 'string' }, projectRevision: nullable({ type: 'string' }),
  },
} as const;

export const openWorkOutputSchema = fromJsonSchema<Record<string, unknown>>({
  type: 'object',
  additionalProperties: false,
  required: ['id', 'access', 'workDocument', 'source', 'item', 'focus', 'nextActions', 'notes'],
  properties: {
    id: { type: 'string' },
    access: { type: 'string', enum: ['editable', 'read_only'] },
    workDocument: nullable({
      type: 'object', additionalProperties: false,
      required: ['documentId', 'revision', 'title', 'expiresAt', 'openInStudioUrl'],
      properties: { documentId: { type: 'string' }, revision: { type: 'integer' }, title: { type: 'string' }, expiresAt: { type: 'string' }, openInStudioUrl: { type: 'string' } },
    }),
    source: nullable(sourceSchema),
    item: nullable({ type: 'object', additionalProperties: true }),
    focus: nullable({ type: 'object', additionalProperties: false, required: ['kind', 'id'], properties: { kind: { type: 'string' }, id: { type: 'string' } } }),
    nextActions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['action', 'reason'], properties: { action: { type: 'string' }, reason: { type: 'string' } } } },
    notes: { type: 'array', items: { type: 'string' } },
  },
});

export const saveWorkOutputSchema = fromJsonSchema<Record<string, unknown>>({
  type: 'object',
  additionalProperties: false,
  required: ['status', 'documentId', 'documentRevision', 'source', 'previousProviderRevision', 'previousProjectRevision', 'linkageNextAction', 'notes'],
  properties: {
    status: { type: 'string', enum: ['committed', 'source_committed_linkage_refresh_required', 'no_connected_source'] },
    documentId: { type: 'string' },
    documentRevision: { type: 'integer' },
    source: nullable(sourceSchema),
    previousProviderRevision: nullable({ type: 'string' }),
    previousProjectRevision: nullable({ type: 'string' }),
    linkageNextAction: nullable({ type: 'string' }),
    notes: { type: 'array', items: { type: 'string' } },
  },
});

/** set:copy:<id>:<memberId> style ids resolve to their project plus a focus. */
const resolveMemberId = (id: string): { workId: string; focus: { kind: string; id: string } } | null => {
  const match = /^(set|card|template):((?:copy|drive):[^:]+):(.+)$/u.exec(id);
  return match ? { workId: match[2]!, focus: { kind: match[1]!, id: match[3]! } } : null;
};

const driveSource = (source: { provider: string; fileId: string; name: string; providerRevision: string; projectRevision: string | null }) => ({
  provider: source.provider, projectId: source.fileId, name: source.name,
  providerRevision: source.providerRevision, projectRevision: source.projectRevision,
});

export const openWork = async ({ access, input, publicOrigin }: { access: StudioAgentAccess; input: OpenWorkInput; publicOrigin: string }) => {
  const studioUrl = (documentId: string, revision: number) => `${publicOrigin}/studio?document=${encodeURIComponent(documentId)}&revision=${revision}`;
  const member = resolveMemberId(input.id);
  const workId = member?.workId ?? input.id;
  const parsed = parseWorkId(workId);
  const accountId = access.entitlement.isSignedIn ? access.entitlement.accountUserId : null;
  const editNext = [
    { action: 'preview_card_set', reason: 'Review the current cards and render before changing anything.' },
    { action: 'save_work', reason: 'After review, write the working document back to its own source with its exact revisions.' },
  ];
  const base = { id: input.id, source: null, item: null, focus: member?.focus ?? null, notes: [] as string[] };

  if (parsed?.source === 'account') {
    const document = await getStudioDocument(access.user.id, parsed.documentId, await getStudioDocumentRetentionHours(access.entitlement));
    const lineage = document.sourceProjectExternalId && document.sourceProjectProvider ? {
      provider: document.sourceProjectProvider, projectId: document.sourceProjectExternalId,
      name: document.sourceProjectName ?? 'CardForge Project.cardforge',
      providerRevision: document.sourceProviderRevision ?? '', projectRevision: document.sourceProjectRevision,
    } : null;
    return {
      ...base, access: 'editable' as const, source: lineage,
      workDocument: { documentId: document.id, revision: document.revision, title: document.title, expiresAt: document.expiresAt, openInStudioUrl: studioUrl(document.id, document.revision) },
      nextActions: editNext,
      notes: lineage ? ['This working copy was checked out from connected storage; save_work writes it back to that source.'] : ['This is a temporary AI working copy with no connected storage source. It expires; use the Studio link to keep it.'],
    };
  }
  if (parsed?.source === 'drive') {
    const result = await checkoutConnectedProjectForAgent({
      access, provider: GOOGLE_DRIVE_PROJECT_PROVIDER, projectId: parsed.fileId,
      expectedProviderRevision: input.expectedProviderRevision, expectedProjectRevision: input.expectedProjectRevision,
    });
    return {
      ...base, access: 'editable' as const, source: driveSource(result.source),
      workDocument: { documentId: result.workingDocument.id, revision: result.workingDocument.revision, title: result.workingDocument.title, expiresAt: result.workingDocument.expiresAt, openInStudioUrl: studioUrl(result.workingDocument.id, result.workingDocument.revision) },
      nextActions: editNext,
      notes: ['A private working copy was created. The Drive project is unchanged until save_work.'],
    };
  }
  const asset = /^asset:(.+)$/u.exec(input.id);
  if (asset) {
    if (!accountId) throw new StudioDocumentStoreError('A linked CardForge account is required to read personal library items.', 401);
    const result = await getPersonalLibraryItem(accountId, asset[1]!);
    if (!result.item) throw new StudioDocumentStoreError('That artwork is no longer in your personal library.', 404);
    return { ...base, access: 'read_only' as const, workDocument: null, item: result.item as unknown as Record<string, unknown>, nextActions: [{ action: 'upsert_card', reason: 'Attach this artwork to a card through an explicit CardForge action; open_work never copies bytes.' }], notes: ['Read-only metadata. Provider credentials and file bytes never enter model context.'] };
  }
  const catalog = /^catalog:([a-z-]+):(.+)$/u.exec(input.id);
  if (catalog) {
    const [, kind, itemId] = catalog;
    const items = await searchStudioCreationLibrary({ query: itemId, kinds: [kind as StudioCreationLibraryKind], limit: 50 });
    const item = items.find((candidate) => candidate.id === itemId && candidate.kind === kind);
    if (!item) throw new StudioDocumentStoreError('That shared catalog item was not found.', 404);
    return { ...base, access: 'read_only' as const, workDocument: null, item: item as unknown as Record<string, unknown>, nextActions: [{ action: 'create_editable_template', reason: 'Build a private Template from this catalog item; the shared catalog itself is read-only.' }], notes: ['Shared catalog items are read-only.'] };
  }
  throw new StudioDocumentStoreError('Unknown id. Use an id returned by find_in_library.', 400);
};

export const saveWork = async ({ access, input }: { access: StudioAgentAccess; input: SaveWorkInput }) => {
  const document = await getStudioDocument(access.user.id, input.documentId, await getStudioDocumentRetentionHours(access.entitlement));
  if (document.revision !== input.expectedDocumentRevision) {
    throw new StudioDocumentStoreError(`The working document is revision ${document.revision}, not ${input.expectedDocumentRevision}. Reload it before saving.`, 409);
  }
  if (!document.sourceProjectExternalId || !document.sourceProviderRevision || !document.sourceProjectRevision) {
    return {
      status: 'no_connected_source' as const, documentId: document.id, documentRevision: document.revision,
      source: null, previousProviderRevision: null, previousProjectRevision: null, linkageNextAction: null,
      notes: ['This working copy has no connected storage source, so there is nothing to write back. It is already saved as a temporary working copy; open its Studio link to keep it.'],
    };
  }
  const result = await commitAgentWorkingProjectToSource({
    access, documentId: document.id, expectedDocumentRevision: input.expectedDocumentRevision,
    provider: GOOGLE_DRIVE_PROJECT_PROVIDER, projectId: document.sourceProjectExternalId,
    expectedProviderRevision: input.expectedProviderRevision ?? document.sourceProviderRevision,
    expectedProjectRevision: input.expectedProjectRevision ?? document.sourceProjectRevision,
  });
  return {
    status: result.status, documentId: result.documentId, documentRevision: result.documentRevision,
    source: driveSource({ ...result.source, projectRevision: result.source.projectRevision ?? null }),
    previousProviderRevision: result.previousProviderRevision, previousProjectRevision: result.previousProjectRevision,
    linkageNextAction: result.linkageFailure?.nextAction ?? null, notes: [] as string[],
  };
};

export const registerWorkTools = ({
  server, publicOrigin, getAccess, toolError,
}: {
  server: McpRegistrationServer;
  publicOrigin: string;
  getAccess: () => Promise<StudioAgentAccess>;
  toolError: (error: unknown) => ToolErrorResult;
}) => {
  server.registerTool('open_work', {
    title: 'Open work found in the CardForge library',
    description: 'Open an id from find_in_library. A project in connected Drive is checked out as a private, revision-safe working copy; an existing AI working copy is returned as is; artwork and shared catalog items open read-only. Only connected storage and AI working copies can be opened; browser-only Sets cannot.',
    inputSchema: openWorkInputSchema,
    outputSchema: openWorkOutputSchema,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    try {
      const access = await getAccess();
      return await observeMcpToolExecution({
        ownerUserId: access.user.id, toolName: 'open_work', input,
        execute: async () => {
          const structuredContent = await openWork({ access, input, publicOrigin });
          return {
            content: [{ type: 'text' as const, text: structuredContent.workDocument ? `Opened working document ${structuredContent.workDocument.documentId} at revision ${structuredContent.workDocument.revision}.` : 'Opened a read-only library item.' }],
            structuredContent,
          };
        },
      });
    } catch (error) { return toolError(error); }
  });

  server.registerTool('save_work', {
    title: 'Save a working document back to its source',
    description: 'Write a working document opened with open_work back to the connected storage project it came from. Requires the exact current working-document revision and refuses stale source revisions rather than overwriting newer content. A working copy with no connected source has nothing to write back.',
    inputSchema: saveWorkInputSchema,
    outputSchema: saveWorkOutputSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    try {
      const access = await getAccess();
      return await observeMcpToolExecution({
        ownerUserId: access.user.id, toolName: 'save_work', input,
        execute: async () => {
          const structuredContent = await saveWork({ access, input });
          return {
            content: [{ type: 'text' as const, text: structuredContent.status === 'no_connected_source' ? structuredContent.notes[0]! : `Saved working document revision ${structuredContent.documentRevision} to “${structuredContent.source?.name}”.` + (structuredContent.linkageNextAction ? ` ${structuredContent.linkageNextAction}` : '') }],
            structuredContent,
          };
        },
      });
    } catch (error) { return toolError(error); }
  });
};
