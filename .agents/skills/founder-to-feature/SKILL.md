---
name: founder-to-feature
description: Use before implementation when Cameron proposes, changes, audits, or approves a substantial CardForge feature, user journey, product behavior, cross-owner interaction, persistence rule, provider-backed workflow, or other objective whose intended outcome is clearer than its full behavioral contract.
---

# Founder to Feature

## Purpose

Translate founder-level product intent into an implementation-ready behavioral contract before code begins.

Cameron normally communicates through desired experience, analogy, frustration with current behavior, visual/use feedback, and short approvals. That is valid product input. Do not require him to specify state machines, persistence ownership, failure semantics, concurrency behavior, provider edge cases, or implementation structure when those can be derived from CardForge's current authorities.

This is a **pre-execution resolution gate**, not a second execution workflow. Once the feature is Ready, hand the accepted contract to `.agents/skills/lean-repository-execution/SKILL.md`. Work inline; no feature-spec files.

## When to use it

Use this skill before implementation when an objective introduces or materially changes any of the following:

- a user journey or interaction model;
- object identity, ownership, persistence, location, copy/move/import/open semantics, or recovery;
- authentication, account transitions, permissions, entitlements, or provider-backed behavior;
- behavior spanning multiple feature owners or surfaces;
- a new product concept or a changed product rule;
- a request framed mainly as desired experience rather than a complete behavioral contract;
- a feature whose implementation could reasonably diverge between two competent agents because product semantics are still implicit.

Routine copy, styling, docs, narrow visual polish, contained bug fixes with an already-established contract, and implementation of an already-resolved behavioral contract may go directly to the lean execution skill.

## Founder-intent rule

Treat Cameron's product language as the source of desired outcome, not as an incomplete engineering ticket.

Valid founder input looks like “Drive should feel like another location” or “This asks me to resume too often.” The agent owns the work of deriving the technical and behavioral consequences that follow from established CardForge truth.

Do not ask Cameron to decide an engineering consequence that is already implied by current product or architecture rules. Escalate only a **founder decision**: a choice that would materially change product philosophy, user expectation, ownership, identity, permission, destructive behavior, or another durable rule and cannot be resolved from current authority.

An initial configurable default, save scheduler, revision engine, file schema, or migration mechanism is not automatically a founder decision. Derive it from the agreed interaction, the existing native lifecycle, and the configurable-choices paragraph of `AGENTS.md`'s Native-first integration rule. Bring back a question only when materially different user outcomes remain valid under current authority.

A **founder decision** is “Should guest work merge into an account that already has work, or remain separate?” An **engineering consequence** is “A failed Move must leave the source recoverable”; resolve those without pushing them back onto Cameron.

## Modes

### Explore

Use Explore when Cameron is brainstorming, comparing approaches, reacting to UX, asking for an audit, or asking “what if”.

In Explore:

- reason about the experience and consequences;
- compare the relevant Drive product Doc, branch-local Product Direction, and current Architecture; surface conflicts rather than choosing one silently;
- surface consequential choices and useful alternatives;
- use prototypes, Product Design tooling, reference research, or flow audits when helpful;
- **do not implement merely because an idea is promising.**

An audit, review, critique, or exploratory conversation is not implementation approval.

### Resolve

Use Resolve when the intended direction is accepted or implementation is requested but meaningful product semantics are still implicit.

Produce a compact behavioral contract in working context. Do not create a spec file unless Cameron explicitly asks for one.

The contract must establish:

1. **Outcome** — what the creator should experience, stated without implementation detail.
2. **Authority** — which current product/architecture/integration rules constrain the feature.
3. **Owners and identities** — canonical owner of each durable datum, object identity, account/provider identity, and any projections or caches.
4. **Invariants** — truths that must remain true across every relevant transition.
5. **State transitions** — how relevant states enter, change, recover, retry, cancel, reload, and exit.
6. **Failure and destructive semantics** — what may change, what must remain recoverable, and what partial success means.
7. **Black-box acceptance** — externally observable behavior independent of implementation structure.
8. **Unresolved founder decisions** — only choices that genuinely require product direction.

### Build

Enter Build only after the Definition of Ready below is satisfied.

Load and follow `.agents/skills/lean-repository-execution/SKILL.md`. Pass the resolved behavioral contract into implementation as the objective boundary.

Implementation agents may choose local engineering details inside the contract, but they may not silently invent new product semantics. If coding exposes a missing semantic decision, return to Resolve for that question before continuing the affected behavior.

## Resolution protocol

### 1. Orient to current truth once

Follow `AGENTS.md` Orientation: read only the affected slices of the Drive product Docs and the canonical repository owners it lists. Current code and live provider state win where authoritative; do not reconstruct a contract from old PR prose or audit reports.

### 2. Prove ownership before adding state

For every new or changed datum, identify its canonical owner before implementation.

State whether each additional representation is the authority, a projection, an ephemeral working value, a provider-owned value, or a rebuildable cache.

Do not add a second persistent owner merely because it makes one implementation path easier.

Before proposing a new store, registry, queue, sync layer, route protocol, abstraction, entitlement, or location concept, prove that the existing owner cannot express the required behavior. Meaningful user/Owner controls should extend that native owner rather than create another persistent authority.

### 3. Extract invariants

Convert desired experience into rules that survive implementation choices.

Prefer statements such as: work identity does not change merely because storage location changes; a provider outage is not an empty collection; Copy creates independent identity while Open does not; destructive source removal happens only after verified destination persistence; authored work remains unchanged or recoverable after a boundary failure.

Do not encode implementation structure as an invariant unless that structure is itself an established architectural rule.

### 4. Model relevant transitions

Consider the states that can change the user's expectation, where relevant:

- first vs existing use; guest → new account; guest → existing account; sign out → same account; account A → account B;
- first provider connection; same-account and different-account reconnect; provider unavailable, offline, rate-limited or timed out; permission revoked or resource missing;
- clean vs dirty local edits; reload, restart, navigation away, cancel and retry; stale revision, concurrent edit, multi-tab or multi-client;
- partial success where a remote mutation succeeds but the response fails;
- desktop, narrow desktop, mobile, keyboard, pointer and touch when the interaction model is affected.

Do not manufacture impossible branches. Apply only states supported by a real persistence, I/O, provider, permission, trust, concurrency, validation, navigation, or enforced-limit boundary.

### 5. Attack the contract before code

Try to break the proposed behavior from the outside.

For Product or High-risk work, generate at least ten materially different counterexamples across the relevant state transitions. For smaller feature work, cover every meaningful boundary even if fewer examples are necessary.

Test assumptions such as “What if the remote write succeeded but CardForge timed out?”, “What if this account already contains durable work?”, “What if permission disappears after the object was opened?”, “What if another tab saves first?” and “What if the user retries?”

A counterexample is useful only if it could change the contract, acceptance criteria, or implementation safety. Do not generate edge-case theater.

### 6. Define black-box acceptance

Acceptance criteria describe observable creator behavior, not function names, source strings, import locations or implementation snapshots. Include normal use, recovery and the highest-risk transitions, so a person or independent agent can evaluate them without knowing the implementation.

### 7. Freeze semantics before parallel implementation

Do not parallelize implementation while two agents could still make different valid decisions about identity, ownership, persistence, permissions, destructive behavior, failure meaning, or user-visible transition rules.

After freeze, parallel work fits tasks with independent owners sharing the accepted contract. Before freeze, parallel investigation is fine when agents collect independent evidence rather than implement competing interpretations.

## Definition of Ready

A substantial feature is Ready only when:

- the creator outcome is clear;
- applicable current authorities are known;
- canonical owners and identities are identified;
- no unproven second persistent owner is being introduced;
- durable invariants are explicit;
- relevant state transitions are resolved;
- failure, retry, partial-success, and destructive semantics are known;
- black-box acceptance criteria exist;
- adversarial review has not exposed an unresolved engineering consequence;
- any remaining ambiguity is explicitly a founder decision or a bounded implementation detail;
- two implementation agents following the contract would not reasonably create conflicting product behavior.

If these are not true, stay in Resolve. Do not use implementation as the mechanism for discovering basic product semantics.

## Optional tools

Product Design, prototypes, reference research or a task tracker may strengthen a phase but never become a source of truth, and routine work with an established contract needs none of them. If the Drive Docs are unavailable for a substantial product change, use branch-local context, flag unchecked newer direction, and stop only the affected behavior when a material decision remains unresolved.

## Living Truth Reconciliation

After accepted behavior is implemented and verified, reconcile what was learned before declaring the objective complete.

Ask: **What is now durably true about CardForge that a new agent must know without reading this PR?**

Promote only verified durable truth into the existing owner `AGENTS.md` names for it (the relevant Drive Doc for changed direction or founder decisions; a canonical repository doc for implementation truth; `AGENTS.md` itself only for repository-wide agent behavior). Development Intelligence and DeepWiki are derived evidence, never destinations for product doctrine.

Use **promote, consolidate, replace**:

1. update the existing canonical section where the truth belongs;
2. merge overlapping rules instead of appending another version;
3. remove or revise superseded language so current docs do not contradict themselves;
4. do not preserve temporary alternatives, implementation diaries, audit reports, rejected approaches, or feature-specific reasoning as permanent doctrine;
5. do not create a new permanent document when an existing authority can own the information.

Comprehension test: could a fresh agent understand why CardForge now behaves this way from `AGENTS.md`, the routed code and the canonical docs, without the feature's history? If not, reconcile before completion. If no durable rule changed, make no documentation change just to prove the step happened.

## Completion handoff

The lean execution workflow owns implementation, verification, Preview review, PR discipline, and merge boundaries.

Completion reports distinguish the accepted outcome, canonical owners affected, invariants proven, verification evidence, durable truth changes, and unresolved decisions or risks. Do not call a feature complete merely because code and tests are green. Completion means the accepted creator behavior is proven and CardForge's living truth still describes the system accurately.
