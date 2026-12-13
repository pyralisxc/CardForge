---
name: lean-repository-execution
description: Use when implementing, refactoring, testing, reviewing, or polishing a CardForge repository objective, especially when Git inspection, agent polling, provider checks, planning, or repeated verification could consume disproportionate time or credits.
---

# Lean Repository Execution

Load after `AGENTS.md` and any required Founder-to-Feature Resolve step, before generic process guidance. `AGENTS.md` owns authority, quality and merge gates; `ORCHESTRATION.md` owns branch, Preview and Main boundaries. This skill owns how an approved objective is changed and verified.

State the risk lane, objective and verification budget in one compact progress update. Write an inline plan only when Cameron asks, material ambiguity blocks work, or the work is high risk. Never write plan, ledger, status or progress files unless Cameron asks.

## Principle

Deliver the approved outcome with the least process that protects correctness and the actual risk boundary. Strict safety does not mean repeated Git ceremony.

## Risk lanes

- **Routine:** copy, styling, branding, SEO, docs, and contained UI.
- **Product:** application behavior, accessibility, data models, exports, and compatibility.
- **High risk:** billing, entitlements, authentication, permissions, security, legal identity or binding terms, production migrations, irreversible persistence, and provider/domain mutations.

## Native-first provider preflight

For a provider/framework change, spend one orientation pass on current official guidance, then answer in your reasoning and the PR summary:

1. What is the provider-native supported path?
2. What CardForge requirement, if any, does it not cover?
3. What is the minimum CardForge-owned behavior that bridges that gap?

If question 2 has no concrete answer, add no wrapper, cache, reconciliation layer, redirect protocol, retry loop, session store, delivery queue or provider abstraction; use or restore the native path.

## Execution

1. **Orient once.** Read the affected owners, current status and only necessary history; reuse that orientation until files, ancestry, requirements or provider state change.
2. **One coherent branch and PR**, targeting `vercel-preview`. Split only at independent ownership or high-risk rollout boundaries; no workflow-only branches or PR chains.
3. **Implement cohesive batches inline.** Use a subagent only for independent investigation or the pre-merge fresh-context review.
4. **Commit milestones**, not every adjustment. With remote GitHub APIs, prepare related blobs/tree entries, create one commit per milestone, then move the branch once.
5. **Keep context lean.** Summarize routine tool output; keep only evidence that changes a decision, proves a check or explains a failure.
6. **Integrate into Preview** once CI verifies the exact head and the fresh-context review passes, preserving `vercel-preview` ancestry. Build toward a substantial Preview checkpoint rather than promoting each feature.
7. **Clean up own local work after integration.** Confirm the work is integrated (including the resulting squash/rebase commit), check for staged, unstaged, untracked and meaningful ignored files and active use, then remove only confirmed disposable own worktrees and local branches. Never delete remote branches without separate approval. Report removals and retained blockers.

## Hard budgets

- **Git:** orientation, pre-commit and pre-PR. Repeat only after state changed or to diagnose a failure.
- **Remote Git writes:** one branch update per coherent milestone.
- **Focused verification:** follow `docs/revision-guide.md#verification-lanes-and-testing-rules`, including its regression-test lifecycle.
- **Full verification:** the required GitHub `verify` job runs `npm run verify:full` once on the candidate and is authoritative; run it locally only for high-risk work, a local/CI discrepancy, or diagnosis that cannot be isolated.
- **Review:** self-review every diff, then one fresh-context review before merge; re-review only blocking fixes.
- **CI:** inspect the final run summary once. Open full logs only to diagnose a failure; reinspect only after a new push or changed check state.
- **Vercel Preview:** ordinary branches are deployment-disabled; `vercel-preview` owns hosted integration, and its merge SHA is the deployed candidate. `ignoreCommand` may skip safe-only diffs but does not replace branch-level gating. On a deployment quota block, stop creating provider-triggering refs; never add commits to chase a check.
- **Providers:** for high-risk changes, one preflight, one approved mutation, one postflight. Do not poll providers during ordinary edits.
- **Agents:** no fan-out by default. Do not poll; after a meaningful wait, request status once, and if there is still no progress, interrupt and take over.

## Loop breaker

Stop when the same command, query or verification is about to run twice without a relevant change, or two consecutive checks produce no new evidence. State what is known, name the unanswered question, and take the smallest action that answers it or report the blocker.

## Verification by lane

- **Routine:** focused check while building; full gate at PR completion.
- **Product:** focused tests plus typecheck/browser evidence as relevant; full gate once.
- **High risk:** Product checks plus failure safety, rollback/recovery, least privilege, idempotency where applicable, and final provider-backed proof.

High risk justifies stronger controls, not rediscovery of unchanged context.

## Reporting

Update Cameron only at a milestone, blocker, approval boundary or completion. Final reports give outcome, ownership, verification, provider proof when relevant, removed legacy, and unresolved risk.
