@AGENTS.md

# Claude Code notes

`AGENTS.md` (imported above) is the working-rules authority; `ORCHESTRATION.md` owns branch, CI and release boundaries. This file only adds what Claude Code sessions need to start fast. Do not duplicate rules here.

## Orient fast

- Where work lives: `docs/architecture.md#where-work-lives` (owner, interface, tests, risk per area). Provider seams: `docs/integrations.md`. Release/recovery: `docs/operations.md`. Open risk: `docs/risk-register.md`.
- Skills live in `.agents/skills/` and are linked into `.claude/skills/` so Claude Code discovers them. Edit them under `.agents/skills/`.

## Commands

- Node `>=22.17` (`.nvmrc`); `npm ci`, then `npm run dev` (port 9002).
- While working: `npm run verify:focused` (derives checks from your diff), `npm run lint`, `npm run typecheck`, `npm run test:product`.
- `npm run verify:full` is the CI `verify` gate; run it locally only for high-risk changes or CI diagnosis (see AGENTS.md Verification rules).
- Browser specs: `npm run smoke:ui` (local), `npm run smoke:preview`/`smoke:hosted` (hosted).

## Release rules

- Feature PRs target `vercel-preview`; merge there only when the PR's exact-head GitHub `verify` is green.
- Nothing merges to `main` until Cameron has verified Preview and approved the exact candidate SHA. A green check or READY deploy is evidence, not approval.
- Supabase migrations are immutable and forward-only: add a new file under `supabase/migrations/`, never edit an applied one (`npm run migrations:check`).
- Production writes, billing/credential changes and permission expansion need explicit approval (ORCHESTRATION.md).

## Local-only files

Personal preferences go in `CLAUDE.local.md` and `.claude/settings.local.json` (both gitignored).
