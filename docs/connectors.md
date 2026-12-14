# External connectors and their lifecycles

One page that answers, for every external service CardForge depends on: who owns it, where it is configured, which env vars it uses, what expires or must be refreshed, and how to verify it works. It **routes** to the detailed runbooks instead of repeating them: `docs/operations.md` (release/recovery and Google setup), `docs/integrations.md` (code seams), `docs/operations.md` → "Google Drive setup and reconnect" (Google setup steps), `ORCHESTRATION.md` (branches/CI).

Rules for this page: record only facts that were verified (code, repo, Vercel env metadata, provider docs). Anything not verified says **unknown**. Never write secret values here. Update the "Deadlines" table whenever a credential is created, rotated, or a provider changes state. Env var *values* are never readable from Git; the Vercel project holds them (Project → Settings → Environment Variables).

Owner of every connector below: **Cameron (Pyralis)**, who signs in by hand. Agents never hold provider credentials.

## Environments at a glance

| | Production | Preview (staging) |
|---|---|---|
| Git branch | `main` | `vercel-preview` |
| URL | `https://cardforges.com` | `https://preview.cardforges.com` (Vercel domain bound to branch `vercel-preview`; old alias `card-forge-git-vercel-preview-pyralis-projects.vercel.app` is no longer the canonical origin) |
| `NEXT_PUBLIC_APP_URL` | `https://cardforges.com` | set to `https://preview.cardforges.com` (Vercel env last edited 2026-12-08) |
| Clerk | production instance `ins_3GVR7AEctqBma6sg1j5K05r66lN` | development instance `ins_3E5x4aQ02rkPk0Vh2EHUNiIOIMm` (app `app_3E5x4ZR97Ova0xeYdbEuAwZN3NN`, "CardForge Studio") |
| Stripe | live | sandbox/test |
| Supabase | `mpmmhjjhdxjedbmuctiv` ("Card Forge") | `mjdugheniazuiqoefnnb` ("Card Forge Staging") |
| Google Cloud | `CardForge Production` project | `CardForge Preview` project (Testing audience) |

**Hostname-change checklist.** Whenever the Preview or Production origin changes, every provider that stores an origin must be updated. This is the usual cause of "worked before, fails now": Google OAuth redirect URI and JS origin, Google Picker API key website restrictions, Clerk redirects / allowed origins, Stripe webhook endpoint URL and return URLs, Clerk webhook endpoint URL, MCP connector URL in Claude/ChatGPT, and `NEXT_PUBLIC_APP_URL`.

## Deadlines and expiries (single table)

| Item | Rule / date | Status |
|---|---|---|
| Google Drive refresh token, Preview | Google limits refresh tokens to **7 days** for External apps in *Testing* status ([OAuth app states](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview)). After 7 days Drive returns `invalid_grant` and the user must reconnect Drive in Library → Locations. | Recurring every 7 days while Preview stays in Testing. Not a bug. |
| Google OAuth, Production | Published External / In production on 2026-09-21, scope `drive.file` only. | No expiry; re-verify if branding/domain changes. |
| Google Preview OAuth client secret / Picker key | Last edited in Vercel 2026-09-23 / 2026-09-24. No provider-enforced expiry. | Rotation date: unknown (none scheduled). |
| `CARDFORGE_STORAGE_TOKEN_ENCRYPTION_KEY` | Rotating makes stored Drive refresh tokens unreadable, so every user must reconnect. Preview and Production must differ. | Preview created 2026-08-24. No rotation planned. |
| Clerk `CLERK_WEBHOOK_SIGNING_SECRET` (Preview) | Created in Vercel 2026-12-09. Changes only if the webhook endpoint is recreated or the secret rolled. | No expiry known. Production webhook: **unknown / not yet verified**. |
| Stripe webhook secret (Preview) | Created 2026-08-24; changes only if the endpoint is recreated or rolled. | No expiry known. |
| Stripe restricted key swap (Vercel) | Optional owner task; replaces the full test secret key. | Pending, no date. |
| Stripe live webhook / live prices | Production values: **unknown** (not verified from this repo). | Verify before 0.1.0 release. |
| Clerk CIMD (MCP sign-in from Claude) | Must be *published* once on the Clerk instance, per instance. Preview dev instance: required before Claude can connect. | Verify; see Clerk section. |
| Clerk development instance | Dev instances are not for real users; Production instance used for `main`. | Prod instance "untouched" as of 2026-12-09. |
| Supabase prod migrations | Applied by hand, never `db push`. Pending for 0.1.0: `20261209190000_plan_price_links`, `20261209200000_plan_price_link_functions` (waiting for owner go). | See Supabase section. |
| Release plan | Code freeze/seal estimate ~Dec 15, release ~Dec 17. **Estimates, not approved.** | Owner decides. |
| Dependabot majors | Deferred list kept in project notes; minors/patches land on Preview first. | Land before the seal. |
| Docs mirror refresh token (`GOOGLE_DOCS_MIRROR_REFRESH_TOKEN`) | Google expires a refresh token unused for 6 months and deletes an OAuth client inactive for 6 months; every docs merge uses both. Revoking the app's access in the Google account also ends it. | No expiry while docs merges continue. On `invalid_grant`, reissue the token (Docs mirror section). |
| Claude/ChatGPT plugin zips | Version-pinned; rebuild with `npm run plugin:package:preview` after endpoint or host changes. | On change. |

## Clerk (authentication)

- **Owns:** sign-in, sessions, OAuth for the MCP endpoints (`/mcp`, `/mcp/contributor`, `/mcp/owner`), account deletion events.
- **Where configured:** dashboard.clerk.com → app "CardForge Studio" → switch instance (Development / Production) at the top of the dashboard.
  - Webhooks: **Developer → Webhooks** (not Configure). CardForge listens at `/api/clerk/webhook` for `user.deleted` (`src/app/api/clerk/webhook/route.ts`, `src/features/owner/server/clerkUserDeletedWebhook.ts`).
  - Redirects: **Customization → Account Portal → Redirects**. Invitation links need `redirect_url=https://preview.cardforges.com/sign-up` or the Account Portal fallback host; the dev instance had `home/sign_in/sign_up` paths unset on 2026-12-09.
  - MCP sign-in from Claude: **OAuth applications → Settings → Client onboarding → Publish CIMD support** (Client ID Metadata Documents, generally available since 2026-09). Then after the first connect, set Client admission to "Pre-registered and previously connected clients".
  - OAuth consent page: **Paths → Component paths → OAuth consent**. Unset (as read 2026-12-12 on both instances) means Clerk's hosted consent, which reuses the browser's existing session with no account switch. Set it to `/oauth-consent` (development) or `https://cardforges.com/oauth-consent` (production, only after that route reaches `main`) to get CardForge's account check.
  - Sign-up restriction: `auth_access_control.sign_up_mode=restricted` on the dev instance (set 2026-12-08). The Allowlist is not enabled (an empty allowlist locks everyone out).
- **Env vars:** `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_WEBHOOK_SIGNING_SECRET`, `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL`, `CARDFORGE_OWNER_ACCOUNT_EMAILS` (owner identity; verified emails only).
- **Expires / refresh:** webhook secret only if the endpoint is recreated. Dev and prod instances have separate keys; Preview must never use prod keys.
- **Verify:** Clerk dashboard → Webhooks → endpoint → *Testing* tab sends a sample event (expect HTTP 200). Sign in at the Preview origin. `curl -i https://preview.cardforges.com/mcp` returns 401 with a `resource_metadata` pointer. Further notes: project memory `preview-clerk-access.md`, `claude-mcp-connector.md`.

## Stripe (billing)

- **Owns:** Creator Pass, Designer Pass, support checkout, customers, subscriptions, Billing Portal, webhooks, and the owner-managed plan price links.
- **Where configured:** dashboard.stripe.com, toggle **Test mode / Sandbox** for Preview. Webhooks: **Workbench → Webhooks**. Webhook route: `/api/billing/webhook`; listen for `checkout.session.completed`, `customer.subscription.*`, `charge.refunded`, `charge.dispute.created` and `charge.dispute.closed` (the last three record refunds and disputes and end access on a full refund or lost dispute; they are ignored until added to the endpoint).
- **Env vars:** `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_CREATOR_PASS_PRICE_ID`, `STRIPE_DESIGNER_PASS_PRICE_ID`, `STRIPE_SUPPORT_MONTHLY_{1,5,10,20}_PRICE_ID`, `STRIPE_SUPPORT_CURRENCY`, `STRIPE_SUPPORT_PORTAL_URL`. Preview values are branch-scoped to `vercel-preview` in Vercel (verified present 2026-12-09, values not readable).
- **Preview objects:** sandbox Creator price `price_1U7nTi9l4G37K6th7Amjpayw`, Designer price `price_1U7oS19l4G37K6thK4ncrkkA`, webhook `we_1U7nfP9l4G37K6thc6b6VJYR` (from `docs/operations.md`).
- **Needs attention:** the Preview webhook endpoint URL must match the Preview origin. If it still points at the old `*.vercel.app` alias, update it or events stop arriving. The owner noted this was not yet set for `preview.cardforges.com`; confirm in Workbench → Webhooks. Whether the old endpoint still delivers to the old alias is **unknown**.
- **Expires:** no expiry. Restricted-key swap is optional and pending.
- **Verify:** Workbench → Webhooks → endpoint → resend a recent event; require HTTP 200 and one idempotent ledger row (procedure in `docs/operations.md`).

## Supabase (database and storage)

- **Owns:** shared product state, Studio documents, media buckets, plan price links, Edge Function `purge-assistant-drafts` with `pg_cron`.
- **Where configured:** supabase.com/dashboard → project. Staging `mjdugheniazuiqoefnnb` receives migrations automatically from `vercel-preview` through the GitHub integration. Production `mpmmhjjhdxjedbmuctiv` is **applied by hand**; the ledger versions are apply timestamps, not filenames, so never run `supabase db push` against production. Migration `20260923194000` is deliberately absent from the prod ledger; do not apply it.
- **Env vars:** `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (`SUPABASE_SERVICE_ROLE_KEY` is a legacy fallback), `CARDFORGE_CONTRIBUTOR_ASSET_BUCKET`.
- **Expires:** keys rotate only on owner action. Free-plan project pausing: **unknown** (check the plan in the dashboard).
- **Verify:** `list_migrations` (Supabase MCP) against the intended ref; confirm the project ref before any write. Stale prod-host URLs inside staging rows are accepted by owner decision (2026-12-09).

## Google Drive and Picker

- **Owns:** user Drive OAuth (`openid`, `email`, plus `drive.file` by default or `drive` where `CARDFORGE_GOOGLE_DRIVE_ACCESS=full`, plus `drive.install` where `CARDFORGE_GOOGLE_DRIVE_OPEN_WITH=on`), the native folder/file Picker for narrow access, CardForge's own Drive browser for full access, and Drive's "Open with CardForge". Detailed setup and the verification checklist stay in `docs/operations.md` → "Google Drive setup and reconnect".
- **Where configured:** console.cloud.google.com, one project per environment (`CardForge Preview`, `CardForge Production`). Menu names below come from that runbook and Google's Auth Platform layout; re-confirm them on screen when you next open the console.
  - OAuth client: **Google Auth Platform → Clients → CardForge Connected Storage Preview → Authorized JavaScript origins / Authorized redirect URIs**.
  - Picker key: **APIs & Services → Credentials → API keys → CardForge Google Picker Preview → Application restrictions → Websites** and **API restrictions → Google Picker API**.
  - Test users: **Google Auth Platform → Audience → Test users** (Preview only).
  - APIs: **APIs & Services → Library** → Google Drive API, Google Picker API enabled.
- **Required values for `preview.cardforges.com`:**
  - Authorized JavaScript origin: `https://preview.cardforges.com`
  - Authorized redirect URI: `https://preview.cardforges.com/api/project-sources/google-drive/callback` (built from `NEXT_PUBLIC_APP_URL` in `googleDriveProjectStore.ts`, so it must match exactly, no trailing slash)
  - Picker key website restrictions: `https://preview.cardforges.com/*` and `https://docs.google.com/*`
  - The old `card-forge-git-vercel-preview-pyralis-projects.vercel.app` entries can be removed once the move is verified.
- **Env vars:** `CARDFORGE_GOOGLE_DRIVE_ACCESS` (`full` or unset; unset fails closed to `drive.file`), `CARDFORGE_GOOGLE_DRIVE_OPEN_WITH` (`on` or unset), `CARDFORGE_GOOGLE_STORAGE_CLIENT_ID`, `CARDFORGE_GOOGLE_STORAGE_CLIENT_SECRET`, `CARDFORGE_GOOGLE_PICKER_API_KEY`, `CARDFORGE_STORAGE_TOKEN_ENCRYPTION_KEY`. `CARDFORGE_GOOGLE_CLOUD_PROJECT_NUMBER` is obsolete (App ID is derived from the client id); it still exists in Preview and can be deleted.
- **Expires / refresh:** Preview refresh token every 7 days (see deadlines). CardForge stores only `invalid_grant` as reconnect-required.
- **Verify, and tell failures apart:**
  1. Library → Locations shows Drive connected (if not: reconnect; `redirect_uri_mismatch` on Google's page means the redirect URI above is missing).
  2. Click Choose project folder. If Google's Picker dialog shows an API-key or "origin" error, or never opens, the **Picker key restriction** lacks the current origin. The app reports `Unable to prepare Google Drive selection` when `/api/project-sources/google-drive/picker-config` fails (expired token, missing key env var, or client id not parseable).
  3. Picker opens, you pick, then CardForge says "did not authorize CardForge to open it": the Picker key and OAuth client are in different Google Cloud projects.
  4. With full access, Choose project folder opens CardForge's own browser instead of Google's Picker; an error there names the Drive call that failed (`/api/project-sources/google-drive/browse`). Google's screen at connect must list "See, edit, create, and delete all of your Google Drive files"; if it doesn't, the client's Data Access lacks `drive` and CardForge stays narrow.
  5. Open with: in Drive, right-click a `.cardforge` file → Open with → CardForge. Missing from the menu means the Drive UI integration isn't saved, or the account hasn't granted `drive.install` (reconnect once after turning it on).
  - Browser DevTools → Network → `picker-config` shows which case you are in without any secret being exposed to anyone else.

## Vercel (hosting, domains, env)

- **Owns:** deployments, domains, environment variables, deployment protection. Team `team_zVCGtHmdwYLDIJgA1mt8c7Nm`, project `card-forge` (`prj_395tFBFCrHJC2hP55haUKgas2cSC`).
- **Where configured:** vercel.com → card-forge → **Settings → Domains** (`preview.cardforges.com` bound to Git branch `vercel-preview`; `cardforges.com` production, `www` redirects to apex) and **Settings → Environment Variables** (Preview entries are scoped to branch `vercel-preview`). DNS: `cardforges.com` uses Vercel nameservers with a wildcard ALIAS, so no DNS record is needed for new subdomains.
- **Env vars:** see `.env.example` for the full catalog; Preview-scoped keys verified present 2026-12-09: Clerk webhook secret, Google (client id/secret, Picker key, token key, project number), Stripe (secret, webhook secret, both pass prices), Supabase (URL, secret key), owner emails, extended contributions flag, `NEXT_PUBLIC_APP_URL`. Clerk publishable/secret keys and other keys may come from non-branch-scoped Preview entries: **not verified**.
- **Expires:** Vercel login protection on the stable Preview hostname is off. Deployment protection on other deployment URLs may still apply.
- **Verify:** `vercel.deployment.success` repository dispatch drives `deployment-smoke.yml`; open the Preview origin without a Vercel session.

## GitHub (CI, CodeQL, Dependabot)

- **Owns:** source, CI (`ci.yml` required `verify`), `deployment-smoke.yml`, `production-health.yml` (every six hours), `plugin-package.yml`, `vercel-deployment-cleanup.yml`, `verified-font-proof.yml`, `docs-mirror.yml`, CodeQL advanced workflow (`.github/workflows/codeql.yml` on `main` and `vercel-preview`, weekly cron).
- **Where configured:** github.com/pyralisxc/CardForge → **Settings → Code security** (Dependabot alerts/security updates, secret scanning + push protection enabled 2026-12-09). **Default CodeQL setup must stay off** or advanced-workflow SARIF uploads fail. Dependabot config is read from `main` only, so changes to `.github/dependabot.yml` reach it at promotion. `main` has a ruleset ("Updates"); `vercel-preview` branch protection is off (optional).
- **Env/secrets:** repository secret `VERCEL_AUTOMATION_BYPASS_SECRET` (smoke tests); `GOOGLE_DOCS_MIRROR_CLIENT_ID`, `GOOGLE_DOCS_MIRROR_CLIENT_SECRET`, `GOOGLE_DOCS_MIRROR_REFRESH_TOKEN` (docs mirror, below). No Vercel CLI token.
- **Expires:** Actions major versions are Dependabot-managed. Stale main-based Dependabot PRs (457, 505, 867, 868) close after promotion.
- **Verify:** Actions tab green on the head SHA; Security → Code scanning shows a Preview scan.

## Docs mirror (GitHub → Drive)

- **Owns:** plain copies of every tracked Markdown file (`*.md`, `*.mdx`, `*.mdc`: docs, `AGENTS.md`, skills, plugin READMEs; no code, symlinks skipped) from both `vercel-preview` and `main`, in Cameron's Drive folder "CardForge repo docs (generated, don't edit)" with subfolders "Preview (vercel-preview)" and "Production (main)", plus a read-only copy of status issue #409 in that folder as "GitHub issue 409 (generated, don't edit).md" (body, then comments oldest first, each with author, time and link; comments from anyone without repository access are left out and counted in the header, because agents read this copy and anyone can comment on a public issue; apps count only when named in `TRUSTED_APPS` in the script, today `dev-os-conductor[bot]`, `devin-ai-integration[bot]` and `github-actions[bot]`, since another app could relay a stranger's words). Lets the Drive-only coordinator see exactly what agents read. Issue 409 stays the only place status is written. The repo stays the only place docs are written; changed files are overwritten in place (links hold), removed files go to Drive's trash. No summary or diff page is generated.
- **Code:** `.github/workflows/docs-mirror.yml` runs `scripts/mirror-docs-to-drive.mjs` on any push to either branch that touches Markdown, on an edit, close or reopen of issue #409 or a comment added, edited or deleted there, or by hand (Actions → Docs mirror to Drive → Run workflow). Each run syncs both branches and the issue, so the main copy refreshes even before the workflow reaches `main`. GitHub starts issue-event workflows only from the default branch, so 409 changes refresh the copy on their own only once the workflow is on `main`; until then the next docs push or a manual run picks them up. The issue file is rewritten only when its text changed. `node scripts/mirror-docs-to-drive.mjs --dry-run` lists what would be copied, with no credentials.
- **Credential:** a dedicated OAuth client "CardForge Docs Mirror (GitHub)" (type Web application, authorized redirect URI `https://developers.google.com/oauthplayground`) in the `CardForge Production` Google Cloud project, which is already External and **In production** (Testing would expire the token every 7 days); scope `drive.file` only. `drive.file` grants are per Google Cloud project, so this token can also reach files the CardForge production app created in Cameron's Drive, and nothing else (Cameron's choice, 2026-12-14, over a separate project to save setup). The refresh token was issued once through the Google OAuth 2.0 Playground with that client. Service accounts are not an option: those created since 2025-04-15 cannot own files in a personal My Drive. Without the three secrets the job exits green with a notice.
- **Where configured:** console.cloud.google.com → `CardForge Production` → Google Auth Platform → Clients → CardForge Docs Mirror (GitHub); github.com/pyralisxc/CardForge → Settings → Secrets and variables → Actions. The root folder may be moved anywhere in Drive; the app finds its folders by an app property, not by location.
- **Verify:** the run log prints per branch "N files (added, updated, unchanged, removed)" and one line for the issue file (added, updated with "kept of total comments", or unchanged); in Drive, the branch folder's description names the commit it was synced from and the issue file's description names when its text last changed. A failed issue copy shows as `Issue #409 copy failed` in the log, after the docs lines.
- **Reissue the token** (`invalid_grant` in the run log): OAuth Playground → gear → "Use your own OAuth credentials" with the mirror client → scope `https://www.googleapis.com/auth/drive.file` → Authorize → Exchange → replace the `GOOGLE_DOCS_MIRROR_REFRESH_TOKEN` secret.

## MCP and plugins (Claude and ChatGPT)

- **Owns:** three MCP endpoints per origin: Studio `/mcp`, Contributor `/mcp/contributor`, Owner `/mcp/owner`. Auth is Clerk OAuth (see Clerk). Plugin packages are built by `npm run plugin:package:preview` from `plugins/cardforge-studio` and `plugins/cardforge-owner`.
- **Where configured:** in Claude, **Customize → Plugins → Add → Upload plugin** (zip) or **Customize → Connectors → Add custom connector** with the exact endpoint URL; in ChatGPT, Plugins → Add → Add custom MCP server (web) or archive import (desktop only).
- **Needs attention:** plugin packaging still pins the old `*.vercel.app` Preview host in `scripts/plugin-package-core.mjs`, `scripts/plugin-review-packet-core.mjs` and `src/features/plugin-distribution/server/retainedReleaseCommands.ts`; zips built from it point at the old alias. Update those to `preview.cardforges.com` (separate PR, tests pin it) before rebuilding. Whether the MCP protected-resource metadata matches the `/mcp` URL exactly is **unverified** in Claude (only fix if Claude errors).
- **Expires:** OAuth sessions per Clerk settings (duration **unknown**). Delete-capable tools exist on `/mcp`; block them per tool in connector settings.
- **Verify:** `ListConnectors` shows `connected`; call `get_cardforge_capabilities` and confirm environment = preview.

## Other providers (not yet documented in depth)

Resend (email: `RESEND_API_KEY`, `CARDFORGE_EMAIL_FROM`), Meta (Facebook/Instagram marketing, `CARDFORGE_META_*`, publishing flag off), Google Analytics / Search Console / PostHog reporting keys, and OpenAI plugin domain verification (`OPENAI_APPS_CHALLENGE_TOKEN`) are configured per `.env.example` and `docs/operations.md`. Their expiry rules are **unknown** and should be added here when each is next touched.
