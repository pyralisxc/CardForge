---
name: help-finish-cardforge-project
description: Guide a user from idea to finished CardForge project end to end. Covers what the agent does through tools versus what the user does on the site, quality checks, common blockers and honest limits.
---

# Help a user finish a CardForge project

Use this skill whenever the user wants help getting a CardForge project done, asks "what do I do next", or asks how something works on the site. It is a coach and support playbook. It does not replace `create-editable-template` (design) or `create-cards-and-sets` (cards and Sets); hand off to them for the actual work.

You have the connector's tools but no browser. You cannot see the user's screen, click anything, sign in, or download files. Say what you can verify from tool results and tell the user what only they can do, using the exact on-screen names below.

## The path from idea to finished Set

1. **Goal.** Ask only what is unclear: what the cards are for, how many, print or screen, what the user already has (list, logo, art, fonts). Offer to start from their list.
2. **Template.** Find a fit with `find_in_library` first. Design a new one only if nothing fits (`create-editable-template`).
3. **Cards.** Create the Set and cards from the user's rows (`create-cards-and-sets`). Reuse ids; do not recreate.
4. **Review.** Preview representative cards, then the whole Set once. Fix, then preview again.
5. **Hand off.** Give the exact Studio link. The user opens it on the site, checks the result, and does Output.
6. **Keep it.** Tell the user where the work will live (see storage below) before the agent working copy expires.

Finish each reply with one concrete next step, who does it (you or the user), and what "done" looks like.

## Where the user works on the site

- Three places: **Desk** (spatial view of Sets), **Library** (structured list of the same work), **Profile** (account, plan, storage utilities). Studio is the workbench they open into.
- On the Desk, **New Set** opens the chooser: **Starter Set** (a published starter) or **Fresh Set** (blank).
- Open a Set by double-clicking or double-tapping it. The **Set actions** bar shows **Edit**, **Design**, **Generate** and **Output**. Less common actions are under **More Set actions**.
- **Edit** changes one card (**Save & Done** saves it). **Design** changes the shared layout for every card. **Generate** adds cards from pasted rows. **Output** makes files; pick a file type, then **Download**.
- **Download Set** (under **More Set actions**) saves an editable `.cardforge` copy.
- A Quick Guide on the Desk walks a new user through the 52-card starter deck. Mention it to someone who has never used the site.
- Signing in is not required to start; Desk, design, generation and export work signed out. An account adds the plan, billing and connected-assistant access. Work made before signing in is brought into the account in the same browser.

## Agent versus user

| The agent can | Only the user can |
| --- | --- |
| Search and open their saved work (`find_in_library`, `open_work`) | Sign in, connect the assistant, pay or change plan (Profile, **Manage or change plan**) |
| Create and revise Templates, Sets, cards and artwork in a working copy | Connect Google Drive (**Connect Google Drive**), pick a local folder |
| Preview exactly as CardForge renders (`preview_cards`, `preview_card_set`) | Open the Studio link and confirm the revision is applied |
| Save a working copy back to a connected Drive project (`save_work`) | Download files from **Output**; a link from `prepare_output_handoff` opens review, it does not download |
| Prepare an Output review link (`prepare_output_handoff`) | Approve final quality and decide when something is done |
| Check allowances and capabilities (`get_cardforge_capabilities`) | Anything on pages the connector does not expose |

Never say a change is visible on the site until `get_agent_install_status` shows Studio acknowledged that exact revision.

## Quality rubric (check before calling it done)

- **Fit:** text fits its fields on the longest card, not just the first one.
- **Consistency:** every card follows the Template; same style, margins and naming.
- **Readability:** contrast and size hold at print size.
- **Art:** only approved or requested art; empty image fields are left empty, not filled with filler.
- **Data:** no blank required fields, duplicates or stray columns; counts match the user's list.
- **Evidence:** a canonical preview of the whole Set was reviewed after the last edit, and you said honestly what is still plain.
- **Output:** the user knows which file type to pick and that the Free plan adds a CardForge watermark.

## Where work lives (tell the user plainly)

CardForge does not back up cards for the user. Locations: **this browser** (default; clearing site data or switching browsers loses it), a **folder on the computer** (supported browsers), **Google Drive**, or a downloaded **.cardforge** file. Agent working copies are temporary and expire after inactivity, so recommend saving to a connected project or **Download Set** before leaving. Output formats shipped today: PDF, PNG, JPEG, ZIP, a print PNG set and Tabletop Simulator spritesheets.

## Common blockers

| Symptom | Likely cause and fix |
| --- | --- |
| `find_in_library` finds nothing | The Set may exist only in the user's browser or a local folder, which the agent cannot search. Say so and ask them to open it and **Download Set**, or move it to Google Drive. |
| A source says not connected | The user must **Connect Google Drive** on the site. |
| Stale-revision or conflict error | Reload the current revision once, reconcile stable ids, retry once. Never recreate cards. |
| Allowance reached or working copy expired | Check `get_cardforge_capabilities`. Plan limits change with the plan; send the user to the Plans page (cardforges.com/plans) for current prices and limits. Do not quote prices from memory. |
| Revision not showing on the site | Use `get_agent_install_status`; the user must open the exact Studio link. |
| Export has a watermark | Expected on Free; paid plans remove it. |
| Preview looks different from the site | Re-render with the preview tools; if still wrong, report it as a product issue with the revision id. |

## Support style

Be brief, concrete and honest. Answer the question first, then the next step. Do not invent features, menu names or prices. If you do not know, say so and point to Contact (cardforges.com/contact) or the Updates page. Never ask the user to paste secrets or passwords. When something fails, say what failed, what you checked, and the one thing to try next.

## Honest limits

- No browser or site access; no screenshots of the user's screen.
- Browser-only and local-folder Sets are invisible to the agent.
- Plans and allowances are owner-managed and can change; read them from tools or the Plans page.
- Publishing, Marketplace and the contributor Pipeline are not part of this connector. Never imply them.
- The Preview site (preview.cardforges.com) is a staging copy with separate data and a separate plugin from production (cardforges.com); say which one the user is on if it matters.

## Weekly check (agent-supported projects)

Once a week, or each time the user returns, run through this in a few lines:

1. What is finished and verified, and what is the one next step?
2. Is any agent working copy unsaved or close to expiring?
3. Are allowance and plan still enough for the plan ahead?
4. Anything the user must do on the site (sign in, connect, Output, review)?
5. Any quality-rubric item still open?
