# Email drafts (server-side drafts of the email box)

Generic toolkit feature, **off by default**. Switched on in Settings > Email > Drafts (needs write permission on `FCRM Settings`; users
without it see no page). The contract shared with the Helpdesk fork (same names, prefix `HD`) is
`docs/piszkozatok/email-draft-contract.md` of the combined dev repo; the decision record is `docs/piszkozatok/adr-piszkozat-doctype.md`.
No client value lives in this app: a site that wants drafts on, with its own interval and retention, loads those settings as data.

## What a user gets

- A **Drafts** icon button with a count badge next to the template button of the email box opens a popup that looks like the template picker
  (search, cards, **New email**, delete with confirmation). On a deal, the drafts of its lead are in their own section.
- A **Save draft** icon button (Ctrl/Cmd+S) and a small state icon: saved (time in the System Settings format) / saving / amber *not saved*
  with the exact reason in the tooltip.
- The **Reply** button carries a badge with the number of drafts of the record; an empty box says "You have N drafts on this record".
- Closing or hiding the box keeps the draft; **Discard** asks, deletes the draft and the files this browser session uploaded for it.
- **My drafts** (`/crm/drafts`, sidebar, command palette) lists the user's drafts on every lead and deal; a card opens the record with the box
  open and the draft loaded (`?draft=<name>`).
- An expiring draft says "Expires in N days" and has a keep icon button (`keep_draft`).
- With the setting off nothing of this exists: the box behaves as before (browser-local text only).

## How it saves

1. Every change goes to a **local copy** at once, scoped by user: `email-draft-local-<user>-<doctype>-<name>`. It wins on the next open when it
   holds unsent changes. A copy left from a time drafts were on is removed once the server says "off".
2. After the idle time (5/10/30/60 s, default 5), at the latest 4x that time while typing, on the button, when the box is hidden and when the tab
   is left (`keepalive`). One request at a time, changes made meanwhile are coalesced into one follow-up.
3. A failure never blocks typing and is never silent: amber state, back-off 5-10-30-60 s, a persistent message after three failures in a row,
   the local copy stays. A refusal that cannot heal (too large, the 20-draft limit, signed out) says why and offers *Try again*.
4. Two tabs editing one draft: the late one gets a **conflict** notice (*Load their version* / *Save as copy*); the server never overwrites.
5. Sending: the send path (`frappe.core.doctype.communication.email.make`) is **not touched**. The box sends first and deletes the draft
   afterwards; the save is paused during the send and a save still in flight is awaited (`settle()`), so the sent text never stays behind as a
   draft. A failing delete is a visible warning, never retried silently. A failed send leaves text and draft untouched.
6. Resuming checks each piece: a deleted attachment is dropped (told), a deleted template is ignored (told), a deleted parent mail makes it a
   new thread (told), an unknown sender keeps the default (told). The text always comes back.

## Data and API

`CRM Email Draft` (+ `CRM Email Draft Attachment`, `CRM Email Draft Cleanup Log`, `CRM Email Draft Notify Role/User`). The reference is plain
text (not a Dynamic Link), so a draft never blocks deleting its lead or deal; `on_trash` and `after_rename` of `CRM Lead` / `CRM Deal` follow.
Only the owner may read or change a draft (DocPerm `if_owner`, `has_permission` hook, `permission_query_conditions`, REST included) and only while
the owner may email on the record. Whitelisted API `crm.api.email_draft`: `get_config`, `list_drafts`, `get_draft`, `save_draft`,
`delete_draft`, `delete_drafts`, `keep_draft`, `my_drafts`, `preview_cleanup`, `get_notify_choices`. Files are never touched by the API.
Settings are fields of `FCRM Settings` (`enable_email_drafts`, `email_draft_autosave`, `email_draft_autosave_seconds`,
`email_draft_retention_days`, `email_draft_expiry_warning_days`, `email_draft_notify_roles`, `email_draft_notify_users`); a missing field counts
as its default, i.e. the feature is off.

## Retention cleanup (irreversible, so protected)

Daily job `crm.extends.email_draft.cleanup_expired_drafts`, does nothing while the feature is off. A draft is deleted only when it **was warned
about on an earlier day** (the warning window is 14 days by default; a job that was down for weeks warns first and deletes on a later run); an
empty draft goes after one day without a warning. The plan is written to a `CRM Email Draft Cleanup Log` row and committed **before** anything is
deleted; the deletion is all or nothing in one savepoint (an error deletes nothing, marks the log *Failed* and writes the Error Log); Frappe's
`Deleted Document` copy stays; **one** summary (not one per draft) goes to the roles and users named in the settings, and a failure with nobody
named goes to the enabled System Managers; the log records who was told. *Preview cleanup* on the settings page (`preview_cleanup`) is the dry
run. Files stay on the record.

## Tests

- Server (test site): `crm.tests.test_email_draft` (API, owner-only incl. REST, limits, conflict, related lead drafts, files, record delete and
  rename, settings access), `crm.tests.test_email_draft_cleanup` (the protected job); shared helpers in `crm/tests/email_draft_helpers.py`.
- Frontend (vitest): `tests/unit/emailDraftCore.test.js` (engine with fake clock and transport), `useEmailDraft.test.js` (glue: local copy,
  send/discard race, resume), `emailDraftComponents.test.js`, `emailDraftSettings.test.js`, `emailDraftStores.test.js`, `navigation.test.js`.
- Playwright: `e2e/tests/email-drafts.spec.ts` (test site only); the Settings page is also walked by `e2e/tests/horizontal-scroll.spec.ts`.
- Hungarian texts: `platform_translations` `scripts/translations/tests/test_crm_email_draft_strings.py` ("Piszkozat", formal "Ön").
