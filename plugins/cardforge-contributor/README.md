# CardForge Contributor plugin

Skills-only companion for people the CardForge Owner has granted Contributor scopes. It connects to the same Studio endpoint (`https://cardforges.com/mcp`) and the same Clerk sign-in as CardForge Studio; there is no separate server. What each account can do is decided by the server from the scopes the Owner grants (`assets.submit`, `library.submit`, `campaigns.draft`, ...). Installing the plugin grants nothing.

Skills: `submit-to-forge-review` (draft, metadata, submit, reviewer feedback, Pipeline engagement) and `draft-marketing-campaigns` (private campaign drafts only).

Build: `npm run plugin:package:contributor` (production) or `npm run plugin:package:preview` (all unpublished Preview plugins). Retained-release admission and the /downloads page still cover Studio and Owner only; adding Contributor there needs a database check-constraint migration and is a separate step.
