# CardForge Working Rules

CardForge is a live service app with local development. This file is the single source of agent rules (`CLAUDE.md` only imports it). A fresh agent must be able to work from the repository and current providers without prior chat history.

Where truth lives: the repository holds code truth, the Drive product Docs hold product intent, and the live release checklist (GitHub issue 409) holds release status. Do not keep release status, targets or progress logs in repository files; evidence may still cite the exact SHA it proves.

## Orientation

Use the exact checked-out revision; `main` is production and `vercel-preview` accumulates development. Live provider and deployed behavior need their own verification. Orient in this order and load only what the objective routes to:

1. `README.md` for the product and source map.
2. `docs/architecture.md#where-work-lives` for the affected owner, focused tests and relevant doc sections.
3. The routed source and doc sections.

Canonical repository owners:

- `docs/architecture.md`: implementation ownership and invariants for this revision.
- `docs/product-direction.md`: branch-local product and interaction contract, not proof of implemented behavior.
- `docs/integrations.md`: provider seams (the human trace map).
- `docs/connectors.md`: each external connector's owner, UI path, env vars, expiry/refresh deadlines and verification; start here when a provider stops working.
- `docs/operations.md`: release, recovery and provider procedure.
- `docs/risk-register.md`: unresolved or accepted risk.
- `docs/revision-guide.md#verification-lanes-and-testing-rules`: how evidence is produced; supporting, not an override of the owners above.
- `ORCHESTRATION.md`: branch, CI, exact-SHA Preview, migration and human-approval boundaries.

Current source and provider state outrank prose. Git history, closed PRs, old chats and audit reports are evidence, not a specification.

Product intent: the [Drive START-HERE Doc](https://docs.google.com/document/d/1hNuPYfEKKx7BUSW5o08EGO5IStoCG-xoMlemAy6xTDM/edit) routes to every product Doc, including [Product and Direction](https://docs.google.com/document/d/15MtwKLVp6x5qd4FhrnL_kIPJVowZtgsOr_qsX9hK4AA/edit), [Experience and Walkthroughs](https://docs.google.com/document/d/1x7BRAfBUTlUUg6A1YhvhMBNquEpS4gtsYsSzmxMwKB4/edit) and the [Version Roadmap](https://docs.google.com/document/d/1t9ZTRQpCiTjS5BhgBAgYoWX-rM4sxePDt59WPYugFIg/edit) (milestone goals, not shipped status). Open only the Doc a substantial product change needs. Drive intent is not proof of implementation or approval to build. Record a real conflict with the branch instead of silently picking a side; if Drive is unreachable, use branch docs and say newer direction was not checked. Confluence links in older docs are historical.

Development Intelligence owns broad code-structure discovery (topology, callers, impact, architecture evidence); confirm consequential conclusions in current source. CardForge keeps no local machine semantic checkpoint. `npm run architecture:report` enforces local dependency and public-interface rules. DeepWiki is optional derived navigation; check its indexed revision before trusting a claim.

**Ship together.** A change to an MCP tool (name, input, output, scope, behavior or contract version) lands in the same PR as the matching plugin skills and README under `plugins/`, the plugin version bump, `docs/integrations.md`, the Studio `SUBMISSION.md` and `REVIEW_CASES.json` when Studio tools change, and the tool-count and contract-version tests. Rebuild the changed plugin zips after merge. When a change alters product direction or a milestone, list the Drive Docs that need a matching edit in the PR description; Drive is updated by the owner or with their approval.

## Workflow

- Substantial new feature, changed product behavior, cross-owner journey, persistence/identity rule, provider-backed workflow, or a founder request clearer in experience than in contract: load `.agents/skills/founder-to-feature/SKILL.md` **before implementation**.
- Once the contract is Ready, and immediately for routine copy, styling, docs, narrow polish and contained fixes with an existing contract: load `.agents/skills/lean-repository-execution/SKILL.md`. It is the sole execution workflow.
- An audit, critique, UX reaction or "what if" is not approval to implement. When Cameron asks to proceed, finish any required Resolve step first.
- Do not create planning ledgers, status diaries, progress folders, feature-spec layers or `docs/superpowers/**` unless Cameron asks.
- Edit repo-local skills only under `.agents/skills/` (`.claude/skills/` links there). Cameron's account-level versions are optional; this repository wins on any conflict.

## Quality and merge gates

- Every bug fix lands with a test that fails without the fix, at the owning canonical boundary; extend the canonical parent's test where one exists rather than adding a per-incident test.
- Before every merge, a fresh-context reviewer that did not write the diff reviews it.
- For user-facing changes, done means the change works on Preview the way a user touches it. Browser checks on Preview are final proof, not a per-step loop.
- Green, reviewed work merges into `vercel-preview` without asking. Merging into `main` needs Cameron's explicit approval of the exact candidate SHA, scope, verification and risks; send the stable Preview link `https://preview.cardforges.com` for accumulated releases, and follow `ORCHESTRATION.md` for Main-based maintenance. A READY deployment is evidence, not approval.

## Native-first integration rule

CardForge owns CardForge product policy. Providers and frameworks own their identity, payment, database, email, analytics, delivery, protocol, cache, redirect, retry and deployment lifecycles whenever those native paths meet the requirement.

Prefer safely configurable choices over hard-coded preferences: defaults and policies on the proper Owner surface, personal preferences with the user, work-specific settings with the work. Distinguish an overridable default from a mandatory policy, permission, allowance or provider constraint, and preserve explicit user choices when defaults change. Derive mechanisms and initial values from the accepted experience; escalate only a genuine product or authority decision. Reuse native lifecycles and existing owners, not a new settings engine.

Before changing an external integration:

- read current official provider/framework guidance once and identify the native solution first;
- use that lifecycle unless a concrete CardForge requirement cannot be met, and state any extra bridge and its reason in the PR;
- prefer deleting a workaround the native path now covers;
- never add a second auth/session store, retry system, delivery ledger, cache, redirect protocol or SDK abstraction for flexibility.

If a provider journey cannot be explained in `docs/integrations.md` in a few hops, simplify before adding a layer.

## Human readability rule

A maintainer should answer "where does this behavior live?" without reconstructing a graph. Keep route composition thin, feature owners explicit, public `client.ts`/`server.ts` interfaces narrow, and large modules split by real responsibility. When fixing a bug, find the native owner and make the smallest change there; no locally convenient workaround.

## Boundary failure contract

Every boundary owner distinguishes **unavailable**, **authentication required**, **not permitted**, **invalid input**, **conflict**, **not found** and **limit reached**. Never turn a provider timeout into signed-out, Free, inactive, empty or missing state, and never claim success after replacing unreadable persisted data with an empty value.

HTTP failures use the shared API error contract: stable code and kind, human message, retryability, correlation id, and a next action or structured limit when relevant. Agent tools preserve the same meaning in their results. UI copy may be friendlier but must keep the distinction.

Local browser work is not a metered allowance: no proactive local quota warnings or cloud-style gates; surface actual browser rejection, corrupt data and unsafe file constraints. Enforce and explain cloud, provider, permission and submission limits at the action that crosses the boundary, keeping the authoritative server/provider check.

No speculative guards for impossible states. A new failure branch must match a real I/O, trust, persistence, concurrency, provider, validation, permission or enforced-cap boundary and leave authored work unchanged or recoverable.

## UI map and browser-check rule

Do not launch a live browser to explore the product. Run the Playwright specs and inspect only a failing test's trace or screenshot (`trace: retain-on-failure`, `screenshot: only-on-failure`; never record otherwise). `tests/product/workflows/guest-journey.spec.ts` freezes the guest journey (open `.cardforge` Set, reload, PNG and Tabletop ZIP, print) at desktop and iPhone 13 widths; run it with `npx playwright test guest-journey` and add new journeys beside it, tagged `@golden` (the only tag CI runs for changed specs). Reuse `helpers/journeyGuards.ts` (console/network/overflow guards) and `helpers/projectScaleBrowser.ts` (seeded workspaces). Assert with roles, `toMatchAriaSnapshot`, and bounding-box/overflow checks, not pixel baselines.

Routes (`src/app/`): `/` landing; `/account` the Desk (guest and signed-in; Sets, cards, Output, plans, profile); `/studio` template authoring; `/plans`, `/how-it-works`, `/about`, `/roadmap`, `/updates`, `/contact`, legal pages; `/sign-in`, `/sign-up`; `/owner` owner tools; `/mcp*`, `/saved-source-preview`, `/pipeline-candidate-review` preview/review surfaces; `/api/**` provider and domain routes.

Selector conventions on the Desk: prefer accessible names (`getByRole`). Stable hooks: `button[data-artifact-id]` (a card), `[data-desk="overview"]`, `[data-desk-arrival-phase="ready"]`, `[data-desk-context-rail]`, `[data-artifact-edit-workspace]`, `[data-scene-artifact]`; `data-testid` only where no role fits (`single-card-export-trigger`, `single-card-export-png-front`, `layout-studio-panel`, `generator-panel`, `studio-ready`). Output opens from the `Output` button (desktop) or `More Set actions` > `Output` (mobile).

## Public roadmap rows

The live `/roadmap` and its Supabase tables own publicly presented capability status and votes. Never present planned capability as shipped. When an official roadmap capability ships, mark it `shipped` (keeping votes) rather than leaving it `planned` or `in_progress`; delete only mistaken or duplicate rows. Closed plans, audits and rollout checklists belong in Git/provider history, not current docs.

## Cameron shorthand

- Short replies like "yes", "do that", "verify it", "push it" or "full clean cut" continue the most recent concrete objective. During Founder-to-Feature Explore or Resolve they advance resolution; they do not skip the Ready gate.
- Map the request to CardForge's actual ownership boundary before choosing tools.
- Requests touching production services, account state, payments, email, owner tools, domain setup or provider dashboards need live-provider verification unless explicitly scoped local-only.
- Do not expand vague approval into broad tool-chasing; use the smallest valid proof path.

## Commands

- Node `>=22.17` (`.nvmrc`); `npm ci`, then `npm run dev` (port 9002).
- While working: `npm run verify:focused` (derives checks from the diff), `npm run lint`, `npm run typecheck`, `npm run test:product`.
- `npm run verify:full` mirrors the required CI `verify` job, which is authoritative; run it locally only for high-risk work, a local/CI discrepancy or targeted CI diagnosis. Browser specs: `npm run smoke:ui` locally, `npm run smoke:preview` / `smoke:hosted` against hosted Preview.
- Push discipline: every push starts a full CI run and cancels the previous one. Batch commits, run `verify:focused` locally, and push once per logical change. Never push only to re-trigger CI; keep draft PRs quiet until ready.
- Migrations are immutable and forward-only: add a new file under `supabase/migrations/`, never edit an applied one (`npm run migrations:check`).

## Verification rules

- Localhost proves provider-independent page and component behavior; Vercel Preview proves a coherent branch deploys and supports browser inspection.
- Auth/provider flows: verify affected behavior on `https://cardforges.com` with the real signed-in owner/developer account when required.
- Do not use raw HTTP to judge signed-in browser behavior; it lacks the real Clerk session.
- Do not recreate retired QA identities to satisfy broad tests.
- If a verification method is invalid for the target, use the correct owner/provider path instead of unrelated tools.
- Keep reports concise: what was checked, what passed, what failed, and whether it matters.

Direct instructions from Cameron override this protocol.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
