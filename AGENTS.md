# CRM — Project Context

## What this project is

Frappe CRM frontend. Vue 3 + frappe-ui. The backend is Frappe Python. Scripts in
`frontend/` only; Python in `crm/` (Frappe app). No build step for Form Scripts —
they run as evaluated strings in the browser.

---

## Where to read before working

| Task | Read first |
|---|---|
| What are we building next | [PLAN.md](./.pi/PLAN.md) |
| Stable API contracts (setFieldProperty, formDialog, helpers) | [SPEC.md](./.pi/SPEC.md) |
| Why code is the way it is (decisions, bugs fixed, history) | [ARCHIVE.md](./.pi/ARCHIVE.md) |
| Form scripting user guide | [feats/form-scripting/guide.md](./.pi/feats/form-scripting/guide.md) |
| formDialog() API reference | [feats/form-scripting/form-dialog.md](./.pi/feats/form-scripting/form-dialog.md) |
| formDialog actions, header actions, Checklist field (icons, layout) | [feats/form-scripting/ui-actions-contract.md](./.pi/feats/form-scripting/ui-actions-contract.md) |
| Hooks for other apps: Settings pages, rename follow-up, where-used providers, status merge event; quotations on a Lead + accepted quotation, copying a Lead (`flags.in_copy`, `copied_from`) | [docs/extension-points.md](./docs/extension-points.md) |

---

## Key files

### Scripting engine
| File | Role |
|---|---|
| `frontend/src/data/document.js` | `useDocument` — loads doc, wires script, patches `save.submit`, exposes triggers |
| `frontend/src/data/script.js` | `getScript` — fetches Form Script records, evaluates class via `new Function`, injects helpers, `setupHelperMethods` |
| `frontend/src/utils/scriptHelpers.js` | `createDocProxy`, `getClassNames` — extracted pure helpers |

### Field rendering
| File | Role |
|---|---|
| `frontend/src/components/FieldLayout/FieldLayout.vue` | Tab/section/column layout. Accepts `context` prop for standalone mode (no useDocument) |
| `frontend/src/components/FieldLayout/Field.vue` | Renders a single field. Calls `useDocument` unless `fieldLayoutContext` is injected |
| `frontend/src/components/FieldLayout/Section.vue` | Section with CollapsibleSection |
| `frontend/src/components/FieldLayout/Column.vue` | Column wrapper |

### Form dialog system
| File | Role |
|---|---|
| `frontend/src/components/Modals/FieldLayoutDialog.vue` | Dialog shell + standalone FieldLayout + local reactive doc |
| `frontend/src/components/Modals/FieldLayoutDialogContainer.vue` | Renders dialog entries from reactive array |
| `frontend/src/utils/renderFieldLayoutDialog.js` | `formDialog()` — pushes to array, returns Promise |
| `frontend/src/components/Modals/GlobalModals.vue` | Mounts FieldLayoutDialogContainer + other app-wide modals |

### Field transforms & validation
| File | Role |
|---|---|
| `frontend/src/utils/fieldTransforms.js` | `processField()`, `findMissingMandatory()`, `parseLinkFilters()` — pure, tested |
| `frontend/src/utils/expressions.js` | `evaluateDependsOnValue()`, `evaluateExpression()` |

### Meta & stores
| File | Role |
|---|---|
| `frontend/src/stores/meta.js` | `getMeta(doctype)` — fetches DocType meta, exposes `getFields()`, formatters |
| `frontend/src/stores/global.js` | `$dialog`, `$socket`, `makeCall` |

---

## Tests

```bash
cd frontend
yarn test:run      # single run
yarn test          # watch mode
```

- **118 tests · ~250ms** — all must pass before committing
- Location: `frontend/tests/unit/`
- Only pure utility functions are unit-tested (no Vue component tests yet)
- Add tests in `tests/unit/` when adding pure logic to `src/utils/`

---

## UI rules guarded by tests

| Rule | How to follow it | Guard |
|---|---|---|
| No horizontal scrolling in Settings, dialogs, dropdowns, sidebars (data tables, kanban and tab bars scroll on purpose) | `min-w-0` on every flex child that holds `truncate` text (`flex-col` parents too); truncated text gets `v-truncate-tip` (native tooltip only while cut); long wrapped text needs no tooltip | `e2e/tests/horizontal-scroll.spec.ts` walks every Settings page (`[data-page]`, so pages from `window.extensions.settings_pages` are included) at 1280/1366/1760 px and every Link dropdown |
| Dates and times follow System Settings (`date_format`, `time_format`, time zone) | Use `utils/dateTime.js` (`formatUserDate`, `formatUserTime`, `formatUserDateTime`, `formatClockTime`) or `formatDate`/`getFormat` from `utils`; never write a literal display format | `tests/unit/dateTimeGuard.test.js` fails on `h`/`hh`/`a`/`A` tokens, `hour12: true` and literal `MMM`/`ddd` display formats |
| Every button has an icon (rule 14); formDialog actions and header actions follow the UI contract | Write `iconLeft="lucide-..."` on every `<Button>` that has a caption (pick the icon from `utils/buttonIcons.js` when the label is in it); runtime buttons (Form Script actions) get a table or fallback icon automatically; contract for `formDialog` actions, `CustomActions` and the `Checklist` field: `.pi/feats/form-scripting/ui-actions-contract.md` | `tests/unit/buttonIconGuard.test.js` (CRM source; the list of exceptions is empty and pinned to 0), `tests/unit/buttonIconGuardExtensions.test.js` (`platform_customize/frontend/src`), `buttonIcons.test.js`, `formDialogActions.test.js`, `customActions.test.js` |
| Status lists (Lead, Deal, Communication) | Read them through `stores/statuses.js` only; the maps are computed from the fetched list and refreshed by the `crm_statuses_updated` realtime event; unknown names get a neutral status, never `undefined` | `tests/unit/statusesStore.test.js`, `crm/tests/test_status_realtime.py` |
| Automation Flow editor shows no English words (action, parameter, event, relationship, field labels, operators, units) | Registry text goes through `translateCapabilities` / `selectChoices` / `unitLabel` (stored values stay identifiers); a Python-registered text needs a `_("...")` literal in `crm/automation/translation_anchors.py`, a framework one in `frontend/src/translationAnchors.js`; the Hungarian text goes to `platform_translations` | `crm/tests/test_automation_translation_anchors.py` (new action/event without anchor = red), `tests/unit/workflowCapabilitiesI18n.test.js`, `tests/unit/workflowEditorI18nGuard.test.js` (no bare-string `:options`), `tests/unit/frameworkFiltersI18n.test.ts` (operator lists; fails if the framework moves them); `platform_translations` `test_crm_automation_anchors.py` (every anchor has a Hungarian text) |
| Automation Flow cards and overview describe a step in plain words (never a technical id, raw Python or raw JSON) | One writer per step: `summaryFor(step, ctx)` in `workflowSummaries.js` (own sentence per action in `ACTION_SUMMARIES`; any other action reads its schema: params flagged `summary`, else the first two simple params). It never throws; an unreadable step keeps a title and gets a warning. Cards are one fixed size (`CARD_WIDTH` x `CARD_HEIGHT` in `workflowSteps.js`, mirrored in the classes of `WorkflowFlow.vue`); the layout leaves room for every nested arm; zoom floor 0.6. The read-only page opens on the overview (`WorkflowOutline.vue`) | `tests/unit/workflowSummaries.test.js` (every action type, removed field, missing schema, junk input), `workflowCards.test.js` (a 10-step follow-up flow through the real capabilities module), `workflowCardLayout.test.js` (no two cards overlap on every branching shape to depth 3; card size and zoom floor read from the component), `workflowOutline.test.js`; `platform_translations` `test_flow_card_strings.py` (every text has a Hungarian translation) |
| Settings pages that other apps add (`crm_settings_pages`) run in the CRM with the host's Vue and controls | Register through the hook, build the bundle as IIFE with `vue` / `frappe-ui` mapped to `window.crmExtensionHost`, use `ctx.components` (Link, Autocomplete, Checklist, TextEditor, Button, Dialog) instead of raw controls; contract and vite config: `docs/extension-points.md`, constants in `src/extensions/hostApi.js` | `tests/unit/extensionSettingsPages.test.js`, `extensionBundleLoader.test.js`, `extensionHost.test.js`, `extensionSettingsPage.test.js`, `extensionSettingsTabs.test.js`, `extensionSourceGuard.test.js` (no raw controls, no foreign `frappe-ui` import in `platform_customize/frontend/src/crm_settings_pages`), `crm/tests/test_settings_pages_unit.py`, `test_settings_pages_boot.py`; the icon and sideways-scroll guards above cover these pages too |
| Statuses of leads/deals are edited on the Statuses settings page (order = kanban column order, merge needs the confirmed number) | `components/Settings/Statuses/`, `crm/api/status_settings.py`; boards follow through doc hooks (`crm/utils/status_views.py`), merge event hook `crm_status_merged` (`docs/extension-points.md` section 3); never write the status order/columns from another place | `crm/tests/test_status_settings.py` (test site), `test_status_views_unit.py`, `tests/unit/statusSettings.test.js`, `statusSettingsComponents.test.js`, `extensionSettingsTabs.test.js` |
| Email drafts (server-side drafts of the email box; off by default, switched on in Settings > Email > Drafts; docs: [docs/email-drafts.md](./docs/email-drafts.md)) | The email box (`EmailEditor.vue`, `CommunicationArea.vue`) only talks to the draft engine through `email-drafts/useEmailDraft.ts`; the send path (`make`) is never changed: send first, delete the draft afterwards, wait for a save in flight (`settle()`) first; a failed save is a visible state, never silent, and the local copy (per user and record) stays; a missing setting field means off; no client value anywhere (values come as data); the Settings page is for whoever may write `FCRM Settings` | `tests/unit/emailDraftCore.test.js`, `useEmailDraft.test.js`, `emailDraftComponents.test.js`, `emailDraftSettings.test.js`, `emailDraftStores.test.js`, `crm/tests/test_email_draft.py`, `test_email_draft_cleanup.py` (test site), `e2e/tests/email-drafts.spec.ts`; `platform_translations` `test_crm_email_draft_strings.py` |
| A renamed status is followed everywhere Frappe's `rename_doc` does not reach | Never rewrite saved views or Translation records by hand: `crm/utils/rename_follow.py` (`after_rename` of the three status doctypes) does it for every rename path; status names are translated by a Translation record whose context is the status DocType (`statusFilterLabel`); ask `crm.api.where_used.get_where_used` before a merge or delete | `crm/tests/test_rename_follow_unit.py` (JSON helpers), `crm/tests/test_status_rename_follow.py` (views, merge, broken JSON, removed field, failing step, translations, where-used), `tests/unit/statusContextTranslation.test.js`; `platform_translations` `test_settings_extension_strings.py` |
| The menu behind the brand button (Settings, apps, help, about) offers no vendor entry (hosting, billing, login to a vendor cloud); Documentation only with a configured help URL. The person's own menu (profile, availability, theme, log out) is the avatar at the foot of the sidebar | `composables/appMenu.js` (rows, saved in FCRM Settings, edited on the Settings page `App menu`, the former `Home Actions`), `components/Layouts/UserMenu.vue` | `tests/unit/appMenu.test.js`, `tests/unit/brandLinks.test.js` |
| The deal's side panel shows the label of every email and phone of its contacts | `components/DealContactDetails.vue` (`ContactLabel`), fed by `get_deal_contacts` (`email_ids` / `phone_nos` carry `label`); the phone page is `pages/MobileDeal.vue` | `crm/tests/test_call_log_and_contact_labels.py` |
| A build never downloads the `whatsapp` app: with the app beside CRM its UI is built in, otherwise an empty stand-in | `frontend/whatsapp-ui.js`, `frontend/whatsapp-stub/` (keep its exports in step with what CRM imports from `@whatsapp/ui`) | `tests/unit/whatsappStub.test.js` |

The `whatsapp` app is not installed on our sites, so the server tests that need it are skipped, permission tests among
them (`crm/tests/test_whatsapp_role_access.py`, `TestWhatsAppMessagePermissions` in
`crm/permissions/test_reference_records.py`). The WhatsApp permission tests must run before anybody switches WhatsApp on.

## Commit style

```
feat: short description
fix: short description
refactor: short description
test: short description
docs: short description
```

Multiple logical commits per PR — one commit per coherent change, not one giant commit.
Pre-commit hooks run prettier + eslint + oxlint automatically. If they modify a file,
`git add` the file again and re-commit.

---

## Docs structure

```
PLAN.md          — future only (phases 3B, 4, 5, 6)
SPEC.md          — stable contracts
ARCHIVE.md       — completed phases + decision rationale
feats/           — user-facing feature docs
archives/        — old docs preserved verbatim
```

When a phase completes: move its spec from PLAN.md to ARCHIVE.md, update SPEC.md if
the API surface changed.
