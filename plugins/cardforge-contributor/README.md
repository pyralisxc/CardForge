# CardForge Contributor plugin

Skills-only companion for people the CardForge Owner has granted Contributor scopes. It connects to its own endpoint (`https://cardforges.com/mcp/contributor`), separate from Studio's `/mcp`, with the same Clerk sign-in; Studio users never see Contributor tools. What each account can do is decided by the server from the scopes the Owner grants (`assets.submit`, `library.submit`, `campaigns.draft`, ...). Installing the plugin grants nothing.

Skills: `submit-to-forge-review` (draft, metadata, submit, reviewer feedback, Pipeline engagement, Roadmap voting), `draft-marketing-campaigns` (private campaign drafts only, including deleting your own unsent draft) and `edit-roadmap` (Owner, or `roadmap.edit`: create, re-date, retitle, status, delete; exact-revision conflicts).

Build: `npm run plugin:package:contributor` (production) or `npm run plugin:package:preview` (all unpublished Preview plugins). Retained-release admission and the /downloads page still cover Studio and Owner only; adding Contributor there needs a database check-constraint migration and is a separate step.
