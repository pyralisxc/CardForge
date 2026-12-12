---
name: create-editable-template
description: Design and refine an editable CardForge Template with native fields, frame structure, and artwork, then hand the approved design to Studio or card-set generation.
---

# Design editable CardForge Templates

Use this skill when the user is designing the reusable visual structure of a card. Keep the work native, editable, and visually reviewable rather than flattening the design into an image. The goal is a Template that looks finished and professional, not a prototype.

## Quality bar: plan with the user, then build from real resources

A thin Template (flat rectangles, one font, default colors, empty slots) is a failure even when it technically saves. Before the first write:

1. **Plan with the user.** Ask only what the request leaves open: what the card is for, game or brand tone, exact size or print format, and what the user already has (logo, frame, artwork, fonts, colors). Summarize the plan in a few lines and get approval. If the user clearly delegates the creative choices, say so and use `decisionMode: "delegated"`; otherwise record `"confirmed"` after they approve.
2. **Use what exists, in this order:** (a) assets the user provided, (b) CardForge library assets, found with `find_in_library` (frames, borders, textures, dividers, icons, fonts, styles, existing Templates), (c) native Studio structure: layered shapes, grouped regions, real typography hierarchy, color palette, borders, shadows, rounded corners. Reuse a published Template or style as a starting point when one fits.
3. **Create new artwork only when the user asks for it and has planned it** (what subject, how many pieces, which slot). Never generate art unprompted to fill a slot. A slot with no approved asset gets a tasteful native treatment or an editable image field the user fills later, not filler art.
4. **Compose with intent.** Establish a clear visual hierarchy (title, art, rules/body, stats), consistent margins, contrast that stays readable, two fonts at most, and a palette of three to five colors taken from the plan. Name every meaningful element and bind every editable field.
5. **Review visually, then improve once.** After the first build, call `preview_template_draft`, compare it against the plan, fix spacing, alignment, contrast, and placeholder look, and preview again before showing it as done. Say honestly what is still plain.

## Production plan shape

`create_editable_template` needs a complete `productionPlan`. Minimal valid example:

```json
{
  "version": 1,
  "decisionMode": "confirmed",
  "purpose": "Fantasy monster cards for a tabletop card game",
  "deliverable": "Print-ready poker-size card front",
  "outputSize": { "width": 63, "height": 88, "unit": "mm" },
  "visualDirection": { "summary": "Weathered parchment with a gold frame", "palette": ["#2b1d12", "#c9a24b", "#f2e6c9"], "typography": ["Cinzel headings", "Lora body"] },
  "editableFieldKeys": ["name", "art", "rules"],
  "assets": [
    { "id": "frame", "name": "Gold frame", "kind": "frame", "role": "Card frame", "source": "cardforge-library", "quantity": 1, "status": "selected", "assetId": "<library asset id>", "binding": "template.border" }
  ]
}
```

`decisionMode` is `confirmed` (the user approved the plan) or `delegated` (the user handed over the decisions). `source` is one of `cardforge-library`, `cardforge-output`, `user-provided`, `custom-generated`, `placeholder`. A selected library asset needs its `assetId`; a selected custom-generated asset needs an `assetUrl`, otherwise keep it `needed`. Every key in `editableFieldKeys` needs a matching field contract.

## Core composition rule

Keep the construction simple:

1. **Frame/background structure** defines the card's visual regions.
2. **Primary artwork** lives in a real native image element.
3. **Editable copy** lives in native text fields inside the frame.

When a selected frame already draws a title plate, rules box, stat region, or other boundary, do **not** add another decorative border around the text inside it. Keep that text transparent and borderless unless the user explicitly wants another panel.

For fixed main art, target the intended native image element with `binding: element.image`. Prefer `attach_template_artworks` when more than one asset or target is changing. Never treat storage success as proof of visual health: after a meaningful Template change, call `preview_template_draft` to verify placement and rendering through the canonical CardForge renderer. Check displayImages: reduced displays preserve the full composition but are not byte-identical to the canonical artifact described by renderArtifact.

CardForge normalizes raster artwork to private WebP storage. An individual raster attachment must be 2.4 MB or smaller before normalization and no dimension may exceed 8192 px. Optimize large transparent full-card frames before attaching.

## Efficient revision workflow

For an existing agent working document, prefer **read once → atomic sparse patch → cheap validation → selective canonical render → final canonical render**.

- Load the current working document once at the start and retain its exact revision plus stable Template/element/Set/card ids.
- Use `patch_working_document` for ordinary multi-part revisions. Patch only changed Template metadata, element properties, field contracts, cards, or Template artwork. Do not resend the full production plan/freeform canvas merely to move or restyle existing elements.
- Give important mutations an `operationId`. If the client times out, call `get_working_document_operation_status` before retrying. A committed receipt means do not repeat the mutation.
- Do not reread after a successful atomic patch merely to learn its new revision; the mutation response is authoritative. Reread only for a revision conflict, a lost/ambiguous response that cannot be reconciled by operation status, or state genuinely omitted from the mutation result.
- Use `validate_working_document` after compound edits when structural confidence is useful. It is intentionally cheap and does not launch Chromium. It does not replace canonical visual validation.
- During iteration, use `preview_cards` for changed/representative cards when a Set already exists, or `preview_template_draft` when the Template itself must be visually reviewed. Avoid repeatedly rendering the entire Set for each small correction.
- Run the full canonical Set preview once at the important final review/milestone. Canonical CardForge rendering remains the visual source of truth.

## Workflow

1. Use `get_cardforge_capabilities` when account tier/role matters, and `get_studio_creation_guide` when starting a new design or CardForge capabilities are unclear. If the user wants to resume earlier agent work without a known document id, use `find_in_library` (source `account`) before creating another draft.
2. Search the CardForge library before inventing a replacement for an existing frame, style, font, texture, divider, icon, or image.
3. Resolve the requested quality once, define the editable fields and meaningful visual slots, and create one accepted production plan.
4. Call `create_editable_template` once for a genuinely new design. Revise that same stable working document; for modern sparse revisions prefer `patch_working_document`, while `update_editable_template` remains supported for whole-template replacement workflows.
5. Batch required fixed artwork when possible, structurally validate after compound mutations, then use selective/canonical preview at meaningful milestones instead of after every granular write.
6. Opening the approved revision installs or updates the same normal personal local Template; the private agent document is only the temporary working handoff. The handoff is revision-bound, so a newer revision of the same document may be applied without reloading the page. Use `get_agent_install_status` when you need evidence that the current server revision was actually acknowledged by Studio rather than merely written by the agent.
7. If that agent-linked Template is later explicitly saved in Template Studio, CardForge syncs the saved Template back to the same private working document when its revision is still current. When the user says they saved Studio changes, reload `get_editable_template` before making the next agent revision. If CardForge reports that the agent draft is newer, preserve the browser copy and reopen the latest CardForge preview instead of overwriting it.
8. This round trip applies only to the linked agent-created Template. Arbitrary browser-local Templates and local card/Set edits remain local-first unless the user uses CardForge's existing transfer, connected-project, or explicit agent handoff workflow.
9. If the user wants individual cards or a complete Set from the approved Template, continue with the CardForge card/Set skill rather than inventing CSV columns or card fields.
10. This connector is for creators only. Submitting to Forge Review or any publication workflow belongs to the separate CardForge Contributor connector; do not attempt it here.

## Safety invariants

Efficiency never weakens CardForge's identity/revision rules. Reuse stable Template/Set/card/element ids, keep exact `expectedRevision` checks, never create replacement objects to work around a stale write, and never claim that a server revision is installed in the browser without installation evidence.

All access, watermark, and export gates remain owned and enforced by CardForge. On the Free plan, `preview_template_draft` and other preview images carry a faint centered CardForge watermark applied on the server; it is expected and is not a design or rendering fault.
