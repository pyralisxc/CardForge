import { fromJsonSchema, type JsonSchemaType } from '@modelcontextprotocol/server';
import { z } from 'zod/v4';
import { observeMcpToolExecution } from '@/features/mcp-usage/server';
import { hasContributionScope } from '@/features/contributor-access/server';
import {
  getRoadmapAdminItems,
  getRoadmapEditItem,
  RoadmapStoreError,
  type RoadmapAdminItem,
} from '@/features/roadmap/server';
import {
  publishOwnerRoadmapCreate,
  publishOwnerRoadmapDelete,
  publishOwnerRoadmapDetails,
  publishOwnerRoadmapStatus,
} from '@/features/owner/server/ownerSiteCommands';
import type { registerPipelineTools } from './mcpPipelineTools';
import type { McpStudioAccess } from './mcpStudioAccess';

const itemType = z.enum(['feature', 'shipped_update', 'roi_checkpoint']);
const status = z.enum(['planned', 'in_progress', 'testing', 'shipped', 'archived_negative_signal']);

/** One flat object (clients handle it better than a union); per-action rules are enforced in {@link editRoadmapItemAsAccount}. */
export const roadmapEditInput = z.object({
  action: z.enum(['create', 'update', 'set_status', 'delete']),
  itemId: z.string().min(1).max(100).optional(),
  expectedUpdatedAt: z.string().min(1).max(64).optional().describe('The item updatedAt from list_roadmap_items_for_edit. Required for update, set_status and delete.'),
  title: z.string().max(200).optional(),
  description: z.string().max(420).optional(),
  itemType: itemType.optional(),
  status: status.optional(),
  visibleMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().describe('YYYY-MM month the item shows under.'),
  monthlyCostCents: z.number().int().positive().optional(),
  expenseProvider: z.string().max(80).optional(),
  expensePlan: z.string().max(80).optional(),
  expenseSourceUrl: z.string().max(500).optional(),
  expenseVerifiedAt: z.string().max(40).optional(),
  expenseState: z.enum(['current', 'planned']).nullable().optional(),
}).strict();

const itemShape = z.object({
  id: z.string(), title: z.string(), description: z.string().nullable(), itemType: itemType, status: z.string(), source: z.string(),
  visibleMonth: z.string(), monthlyCostCents: z.number().nullable(), expenseProvider: z.string().nullable(), expensePlan: z.string().nullable(),
  expenseSourceUrl: z.string().nullable(), expenseVerifiedAt: z.string().nullable(), expenseState: z.string().nullable(),
  shippedAt: z.string().nullable(), updatedAt: z.string(),
}).strict();

export const roadmapEditListInput = z.object({ itemId: z.string().min(1).max(100).optional().describe('Read one exact item (any source, including a user suggestion). Omit to list all official items.') }).strict();
export const roadmapEditListResult = z.object({ items: z.array(itemShape) }).strict();
export const roadmapEditResult = z.object({
  action: z.enum(['create', 'update', 'set_status', 'delete']),
  itemId: z.string().nullable(),
  item: itemShape.nullable(),
  committed: z.literal(true),
  activityRecorded: z.boolean(),
  refreshComplete: z.boolean(),
  warning: z.string().nullable(),
}).strict();

const EDIT_FIELDS = ['title', 'description', 'itemType', 'visibleMonth', 'monthlyCostCents', 'expenseProvider', 'expensePlan', 'expenseSourceUrl', 'expenseVerifiedAt', 'expenseState'] as const;

const fail = (message: string, status = 400): never => { throw new RoadmapStoreError(message, status); };

/** Details edits keep the website rule (Owner or roadmap.edit); create, status and delete are Owner-only like the website. */
export function assertRoadmapEditAccess(access: Pick<McpStudioAccess, 'isOwner' | 'scopes'>, action: 'read' | 'create' | 'update' | 'set_status' | 'delete') {
  if (access.isOwner) return;
  if ((action === 'read' || action === 'update') && hasContributionScope(access.scopes, 'roadmap.edit')) return;
  throw new RoadmapStoreError(action === 'update' || action === 'read' ? 'Roadmap editing permission (roadmap.edit) is required.' : 'Owner access is required for this Roadmap change.', 403);
}

const toItem = (row: RoadmapAdminItem) => itemShape.parse({ ...row });

export async function listRoadmapItemsForEdit(access: Pick<McpStudioAccess, 'isOwner' | 'scopes'>, input: unknown) {
  const parsed = roadmapEditListInput.safeParse(input);
  if (!parsed.success) return fail('Provide an exact itemId or nothing.');
  assertRoadmapEditAccess(access, 'read');
  if (parsed.data.itemId) return roadmapEditListResult.parse({ items: [toItem(await getRoadmapEditItem(parsed.data.itemId))] });
  return roadmapEditListResult.parse({ items: (await getRoadmapAdminItems()).map(toItem) });
}

export async function editRoadmapItemAsAccount(access: Pick<McpStudioAccess, 'isOwner' | 'scopes' | 'user' | 'email'>, input: unknown) {
  const parsed = roadmapEditInput.safeParse(input);
  if (!parsed.success) return fail('Roadmap edit input is not valid: use action create, update, set_status or delete with the documented fields only.');
  const v = parsed.data;
  assertRoadmapEditAccess(access, v.action);
  const actor = { userId: access.user.id, email: access.email };
  const done = (action: typeof v.action, itemId: string | null, item: RoadmapAdminItem | null, p: { receipt: { activityRecorded: boolean; refreshComplete: boolean } }) => roadmapEditResult.parse({
    action, itemId, item: item ? toItem(item) : null, committed: true, activityRecorded: p.receipt.activityRecorded, refreshComplete: p.receipt.refreshComplete,
    warning: p.receipt.activityRecorded ? null : 'The change committed but its activity log entry could not be recorded.',
  });

  if (v.action === 'create') {
    if (v.itemId || v.expectedUpdatedAt) return fail('create takes no itemId or expectedUpdatedAt.');
    if (!v.title) return fail('create requires a title.');
    const before = new Set((await getRoadmapAdminItems()).map((item) => item.id));
    const publication = await publishOwnerRoadmapCreate({ actor, input: { userId: access.user.id, userEmail: access.email, title: v.title, description: v.description, itemType: v.itemType, status: v.status, visibleMonth: v.visibleMonth, monthlyCostCents: v.monthlyCostCents, expenseProvider: v.expenseProvider, expensePlan: v.expensePlan, expenseSourceUrl: v.expenseSourceUrl, expenseVerifiedAt: v.expenseVerifiedAt } });
    const created = (await getRoadmapAdminItems()).find((item) => !before.has(item.id)) ?? null;
    return done('create', created?.id ?? null, created, publication);
  }

  if (!v.itemId) return fail(`${v.action} requires itemId.`);
  if (!v.expectedUpdatedAt || !Number.isFinite(Date.parse(v.expectedUpdatedAt))) return fail('Read the item with list_roadmap_items_for_edit and pass its exact updatedAt as expectedUpdatedAt.', 409);

  if (v.action === 'set_status') {
    if (!v.status) return fail('set_status requires status.');
    const publication = await publishOwnerRoadmapStatus({ actor, input: { itemId: v.itemId, status: v.status, expectedUpdatedAt: v.expectedUpdatedAt } });
    return done('set_status', v.itemId, publication.value, publication);
  }

  if (v.action === 'delete') {
    const current = await getRoadmapEditItem(v.itemId);
    if (current.updatedAt !== v.expectedUpdatedAt) return fail('This item changed since you read it. Read it again before deleting.', 409);
    const publication = await publishOwnerRoadmapDelete({ actor, itemId: v.itemId, userId: access.user.id });
    return done('delete', v.itemId, null, publication);
  }

  const details = Object.fromEntries(EDIT_FIELDS.filter((key) => v[key] !== undefined).map((key) => [key, v[key]]));
  if (Object.keys(details).length === 0) return fail('update needs at least one field to change.');
  const current = await getRoadmapEditItem(v.itemId);
  const publication = await publishOwnerRoadmapDetails({ actor, input: { ...details, itemId: v.itemId, expectedUpdatedAt: v.expectedUpdatedAt, itemType: current.itemType } });
  return done('update', v.itemId, publication.value, publication);
}

export function registerRoadmapEditTools({ server, getReadAccess, toolError }: Parameters<typeof registerPipelineTools>[0]) {
  server.registerTool('list_roadmap_items_for_edit', {
    description: 'Read the Roadmap items you may edit, with the exact updatedAt needed for edit_roadmap_item (official items, or one exact item by id including a user suggestion). Owner, or a Contributor granted roadmap.edit. Read-only.',
    inputSchema: fromJsonSchema<Record<string, unknown>>(z.toJSONSchema(roadmapEditListInput, { io: 'input' }) as JsonSchemaType),
    outputSchema: fromJsonSchema<Record<string, unknown>>(z.toJSONSchema(roadmapEditListResult) as JsonSchemaType),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async (input) => {
    try {
      const access = await getReadAccess();
      return await observeMcpToolExecution({
        ownerUserId: access.user.id, toolName: 'list_roadmap_items_for_edit', input,
        execute: async () => { const result = await listRoadmapItemsForEdit(access, input); return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result }; },
      });
    } catch (error) { return toolError(error); }
  });

  server.registerTool('edit_roadmap_item', {
    description: 'Edit the public Roadmap through the same server commands and Owner activity log as the website. action create (Owner), update details (title, description, visibleMonth, expense fields; Owner or roadmap.edit), set_status (Owner), delete (Owner; permanent, also used to merge a duplicate away: vote on the surviving item first with vote_roadmap_item). update, set_status and delete require the item\'s exact updatedAt from list_roadmap_items_for_edit; a stale value returns a 409 conflict and writes nothing, so read again and retry deliberately. Website-release items are managed in the update notes editor and are refused. Reordering is not supported by the app. Only when the user asks and has confirmed the exact item and change.',
    inputSchema: fromJsonSchema<Record<string, unknown>>(z.toJSONSchema(roadmapEditInput, { io: 'input' }) as JsonSchemaType),
    outputSchema: fromJsonSchema<Record<string, unknown>>(z.toJSONSchema(roadmapEditResult) as JsonSchemaType),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    try {
      const access = await getReadAccess();
      return await observeMcpToolExecution({
        ownerUserId: access.user.id, toolName: 'edit_roadmap_item', input,
        execute: async () => { const result = await editRoadmapItemAsAccount(access, input); return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result }; },
      });
    } catch (error) { return toolError(error); }
  });
}
