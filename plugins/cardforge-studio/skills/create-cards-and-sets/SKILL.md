---
name: create-cards-and-sets
description: Create, revise, organize, visually review, and safely commit CardForge Sets, cards, and per-card artwork from approved reusable Templates.
---

# Create and revise CardForge cards and Sets

Use this skill when the user wants actual card instances: one card, a deck/Set, bulk generation from a list, unique artwork across cards, cleanup/reorganization, or collaborative work on a connected CardForge project. Reusable Template design stays separate from Artifact content.

## Core model

- **Template** = reusable visual design authority: layout, field contract, styling, and face role.
- **Card / Artifact** = one stable content-bearing instance using a front Template and optional compatible back Template.
- **Set** = a named body of work containing Artifacts and explicitly referencing the reusable Templates participating in that work. A Set does not own or clone those Templates.
- **Connected project** = a durable `.cardforge` project in a user-authorized provider such as Google Drive.
- **Agent working document** = a temporary private revisioned collaboration copy used for agent edits and exact Studio handoff. A successful agent write changes this document, not the browser workspace or connected provider project automatically.
- **Project** = the complete local CardForge workspace.

CardForge remains local-first. Browser-only Sets stay private to that device until the user explicitly moves them through a portable file, local folder, connected provider project, or temporary agent handoff.

## Quality rule

Finished-looking results come from CardForge's own structure, not from filler. Pick the Template that fits the content, reuse library and user-provided assets first, keep copy short enough to fit its fields, and preview before calling anything done. Generate new artwork only when the user asks for it and has said what they want (subject, count, which cards). If a card has no approved art, leave its image field empty or use the Template's native treatment; do not invent art to fill it. If the Template itself looks thin, say so and switch to the template-design skill instead of shipping a plain Set.

## Capability rule

Use `get_cardforge_capabilities` when the account tier, project capability, or allowed workflow matters. Normal signed-in customers can use private Studio/card collaboration and connected-project tools. Publication and site operations are not part of this connector; never imply higher privileges.

When continuing prior agent work without a known document id, use `find_in_library` (source `account`) before creating another draft.

## Artwork and assembly rule

Image generation creates standalone artwork assets only. Never generate a flattened finished card as a substitute for CardForge assembly. Once standalone artwork exists, return control to CardForge: the Studio Template, card data, renderer, and Set workflow assemble the finished card.

Artwork source limits are real workflow constraints. One incoming artwork source must be 2.4 MB or smaller before normalization; one mutation may contain at most 64 artwork files and 32 MB aggregate input. Prefer optimized PNG/JPEG/WebP or a public HTTPS source URL. CardForge decodes and normalizes all accepted raster formats, including WebP, before private storage. Large transparent full-card frames are especially likely to need optimization before attachment.

Storage success is not visual proof. Private/reference diagnostics establish that data can be resolved; canonical CardForge rendering establishes whether it actually decodes and renders correctly.

## Finding and opening existing work

Call `find_in_library` instead of guessing what exists. It searches connected Google Drive projects and artwork, AI working copies and the shared CardForge catalog, and reports per source whether it was searched, not connected or unavailable. It cannot see Sets that exist only in the user's browser or a local folder; say so plainly instead of reporting "nothing found" when a source was not searched. Pass a project id as `inSet` to list the Sets, cards and Templates inside it.

When the user asks the agent to work on an existing project:

1. Call `find_in_library`, then `open_work` with the exact id. A Drive project becomes a temporary private working copy with its exact provider and CardForge project revisions; the Drive project is unchanged. An existing AI working copy is returned as is.
2. For reading only, stop after the open state is understood. For edits, continue against that exact working-document revision.
3. Read the working state/contract once, retain its stable ids, and use the efficient revision workflow below.
4. Use selective canonical rendering while iterating and `preview_card_set` once at final/important review. The full contact sheet is composed only from canonical CardForge-rendered cards; it is not a separate Template interpretation. Native images share one response budget. Check displayImages for byte-identical versus reduced displays; renderArtifact/renderArtifacts still describes the unchanged canonical artifacts, and the separate Studio URL targets the exact revision.
5. If the user wants the durable project updated, call `save_work` with the working-document id and exact revision. CardForge refuses stale saves rather than overwriting newer provider work. A working copy with no connected source has nothing to write back; `save_work` says so.
6. Provider deletion remains a provider-owned human action unless a published tool explicitly supports that exact commitment boundary.

Do not describe `open_work` as a provider update, and do not describe a successful agent document write as visible in Studio until the exact revision has been applied there.

## Exact-contract and identity rule

For an unfamiliar Template/Set, call `get_card_generation_contract` before writing fields. Never guess card columns, image keys, or generation design. If a Set has more than one front Template, pass the exact `templateId`; pass the exact `backingTemplateId` when a particular back is intended, or `null` for front-only cards. CardForge must never choose an arbitrary representative/first card as generation authority.

Reuse a known contract while that exact Template contract is unchanged. On revisions and retries, reuse the same Set and card ids rather than creating replacements.

Template ids: `get_card_generation_contract` returns `frontTemplateId`/`backingTemplateId`. Use those exact values on card writes. When a Set references exactly one front Template, a new card that omits `templateId` uses it and the result says so; with more than one Template, always pass `templateId`.

For **new cards**, `writeMode: create` is preferred when duplicates would be harmful. In a multi-Template Set, each new card carries the intended `templateId` (and back choice when applicable). CardForge can derive a deterministic id when a new card omits `cardId`, but the returned id becomes the identity for every later change.

For **existing cards**, content edits preserve the Artifact's current Template relationship. A card-data write must not silently retarget an existing Artifact to another Template. Prefer `patch_cards` when changing only selected fields. It requires stable `cardId`, has no card-creation path, distinguishes explicit `unsetFields` from unchanged fields, commits the batch in one revision, and preserves unrelated legacy/orphaned stored values with warnings. Existing `upsert_cards` with `writeMode: revise` remains supported for whole-card/contract-shaped revisions and still fails rather than silently creating a replacement card when an id is missing or stale.

When the connector reloads or a mutation response is lost, do not create replacements and do not blindly retry. If the mutation had an `operationId`, call `get_working_document_operation_status`; a committed receipt is terminal. Otherwise reload the current revision once and reconcile stable ids before deciding whether a retry is necessary.

## Efficient revision workflow

For ordinary existing Template/Set/card edits, optimize for:

**read once → atomic sparse patch → cheap validation → selective canonical render → final full canonical render**

1. Load the current working document/contract once and retain exact revision plus stable Template, Set, card, and element ids.
2. Use `patch_working_document` when one user request spans Template layout/metadata, multiple existing cards, and/or multiple Template artwork bindings. One valid call should commit all changes as one revision or none.
3. Use `patch_cards` for a card-only sparse batch. Do not reconstruct unchanged card payloads.
4. Use `attach_template_artworks` for multiple fixed Template assets instead of one revision per image.
5. Give important mutations an `operationId`. Reconcile timeouts with `get_working_document_operation_status` before any retry.
6. Use `validate_working_document` for cheap structural checks after compound edits. It does not launch Chromium and does not replace visual review.
7. Use `preview_cards` with changed or representative stable card ids during iteration to inspect native CardForge-rendered representative cards. Do not render the full Set after every small correction.
8. Use `preview_card_set` once at a meaningful final/milestone review. Multi-Template Sets render each Artifact with its own exact Template relationship.

On the Free plan every preview image carries a faint centered CardForge watermark, stamped by CardForge's server; paid plans see clean previews. The watermark is expected, not a rendering or layout fault, so do not try to move content around it.
9. Reread only on revision conflict, irreconcilable lost response, a Template contract change that requires new field knowledge, or when a mutation result genuinely omitted state needed for the next step.

A normal request such as “move these medallions under the frame, update their artwork, preserve the nine cards, and verify it” should generally be one initial read, one compound mutation, optional cheap validation, one selective canonical preview, and one final full Set preview—not repeated full-template resends and rereads.

## Card and Set workflow

1. For a genuinely new concept, create or revise the working Set with `upsert_card_set`. Reuse the returned stable Set id.
2. Resolve the intended Template and call `get_card_generation_contract` before the first new-card write or after that Template contract changes. In multi-Template Sets, pass the exact Template id rather than relying on Set/card order.
3. For a new multi-card concept, a small representative sample is useful only while the Template/visual contract is unproven. Once verified, generate the requested full Set without unnecessary approval loops.
4. Put per-card artwork in the same card object's `artwork` array when using `upsert_card(s)`, using an exact contract image field key. Prefer a generated/uploaded public HTTPS `sourceUrl`; use bounded raw base64 only when no URL is available.
5. Use `move_cards`, `delete_cards`, and `delete_card_set` for ordinary maintenance rather than recreating Sets. Moving cards preserves their Template identities and establishes those Template references in the destination Set. `delete_card_set` refuses a non-empty Set unless `deleteCards: true` is explicitly used after the user asks for that destructive result.
6. Use selective preview during revision work, then full `preview_card_set` for final Set review. Structural diagnostics alone are not sufficient visual proof.
7. Open the exact returned Studio revision to apply/update the normal local Template, Set, and cards. Finished card work opens in **Sets**, not Make Cards.
8. When needed, call `get_agent_install_status` to distinguish “revision exists on the server” from “this exact revision has been acknowledged as applied by Studio.” Never tell the user a revision is visible locally without that evidence.
9. In CardForge Studio, users can continue editing, export finished media, transfer editable CardForge files, and manage connected project locations. Do not invent a parallel transfer format in chat.

If CardForge reports a working-document, provider, project, Template, or selection conflict, reload the current state and retry the intended operation with the new expected revision while preserving stable identities. Never choose a winner silently.