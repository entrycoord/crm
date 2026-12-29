# Extension points for other apps

The CRM fork stays generic and standalone (decision D26): nothing here is client data, and with no
other app installed the CRM behaves exactly as before. Other apps (today `platform_customize`)
plug in through the hooks below. Every hook is read at boot / request time, a broken extension is
logged and skipped, and the rest of the CRM keeps working.

| Hook (in the other app's `hooks.py`) | Purpose | Section |
|---|---|---|
| `crm_boot_extensions` | extra boot data (`window.extensions.*`), e.g. the "Report an issue" entry | existing |
| `crm_head_stylesheets` | stylesheets after the CRM CSS (theme) | existing |
| `crm_head_scripts` | deferred `<script src>` tags at the end of `<head>` (e.g. an analytics loader) | 6 |
| `crm_settings_pages` | pages in the CRM **Settings** dialog | 1 |
| `crm_record_tabs` | extra tabs on the **Lead**, **Deal** and **Contact** pages | 4 |
| `crm_sidebar_items` | menu items in the sidebar (and the phone drawer) | 9 |
| `crm_where_used` | "where is this status used" rows for the merge / delete confirmation | 2 |
| `crm_status_merged` | react after two statuses were joined ("Move records to...") | 3 |

---

## 1. Settings pages (`crm_settings_pages`)

Rule 10: what the client's staff configure must be reachable inside the CRM. An app registers a
page; it shows up in the Settings sidebar and its code runs inside the CRM page.

### 1.1 Registration (server)

```python
# hooks.py of the other app
crm_settings_pages = ["my_app.crm_pages.settings_pages"]

# my_app/crm_pages.py
def settings_pages():
    return [
        {
            "key": "status-checks",                      # required, [A-Za-z0-9_-], unique, also data-page=
            "label": _("Status checks"),                  # required, already translated (_())
            "bundle_url": "/assets/my_app/crm_pages/status_checks.js",  # required, /assets/... or https://
            "icon": "lucide-list-checks",                 # optional, lucide name, default "puzzle"
            "group": "automation",                        # optional: user|system|email|automation|customization|integrations
            "css_url": "/assets/my_app/crm_pages/status_checks.css",    # optional
            "contract": 1,                                # optional: host contract the bundle was built for
            "doctype": "My Settings Doctype",             # optional: for users who may WRITE this doctype
            "roles": ["Some Role"],                       # optional: for these roles instead (rarely needed)
        }
    ]
```

* `crm/utils/settings_pages.py` validates every descriptor, drops the invalid ones (logged), keeps
  the first of a duplicate key, filters by the user's permissions and puts the list into
  `window.extensions.settings_pages`. No page registered = the key is absent = stock dialog.
* Who sees the page: with `doctype`, whoever may **write** that doctype (the usual choice: the
  permission of the data the page edits, so a Custom DocPerm hides the page too); with `roles`, those
  roles; with neither, the **settings managers** (write permission on `FCRM Settings`). No role name is
  built into the CRM. This only decides who **sees** the page: the page's own API (whitelisted methods)
  must check permissions again; the server never trusts the hidden sidebar entry.
* The built-in pages follow the same rule (plan Q6: a user without manager rights sees **no** Settings
  page but his own Profile and Preferences). The boot key `settings_access` maps every built-in page key
  to the write permission of the doctype behind it (`BUILT_IN_PAGE_DOCTYPES` in
  `crm/utils/settings_pages.py`; Statuses = `CRM Lead Status` / `CRM Deal Status`, Telephony = the agent's
  own `CRM Telephony Agent`, everything not listed = `FCRM Settings`). Command palette, the board's
  "Manage statuses" button and the template picker follow it. A browser that finds no entry falls back to
  the old role check. A group without a visible page disappears.
* The browser checks the descriptor again (`src/extensions/settingsPages.js`); a key that a
  built-in page already uses is refused.
  Settings opens from the menu behind the brand button; the page that edits that menu has the key
  `App menu` (`Home Actions` before the upstream v16.10.0 merge).

### 1.2 The bundle (decision of the B1 spike)

Spike result: **embed with the host's Vue, not an iframe.** The bundle is a classic script
(IIFE) whose build maps `vue` and `frappe-ui` to objects the CRM provides. A real Vue SFC page
with the CRM `Link`, `Checklist`, `Button`, a `Dialog`, its own CSS and the host theme ran in the
Settings dialog of the demo site; the bundle is ~2 KB (a bundle with its own Vue is ~300 KB).

| Option | Result |
|---|---|
| **IIFE, `vue` / `frappe-ui` external via `window.crmExtensionHost`** | chosen: one Vue instance, host controls (with all their fixes) usable, theme and tokens inherited, no second scrollbar, no import map needed |
| ES module with bare `vue` imports | needs an import map in `crm.html` before any module loads; `crm.html` is produced by the Vite build, so fragile |
| bundle with its own Vue | works, but host components cannot be rendered by a second Vue copy (shared internals); +300 KB |
| iframe | no host components, own scrollbar, theme has to be re-implemented: last resort only |

The CRM exposes (`src/extensions/hostApi.js` is the source of truth, a test keeps it in step):

```js
window.crmExtensionHost = {
  contract: 1,
  vue,                     // the CRM's Vue (namespace)
  frappeUi,                // Badge Button Dialog Dropdown ErrorMessage FormControl LoadingIndicator Popover Switch TextInput Tooltip toast
  register(key, page),     // see below
}
```

Build the bundle (Vite, library mode) with these externals:

```js
// vite.config.js of the other app's frontend
build: {
  lib: { entry: 'src/crm_settings_pages/main.js', formats: ['iife'], name: 'MyCrmPages', fileName: () => 'status_checks.js', cssFileName: 'status_checks' },
  rollupOptions: {
    external: ['vue', 'frappe-ui'],
    output: { globals: { vue: 'crmExtensionHost.vue', 'frappe-ui': 'crmExtensionHost.frappeUi' } },
  },
}
```

The entry registers the page:

```js
import Page from './Page.vue'

let app = null
window.crmExtensionHost.register('status-checks', {
  contract: 1,
  mount(el, ctx) {
    app = ctx.createApp(Page, { ctx })   // a Vue app that already has the CRM plugins
    app.mount(el)
  },
  unmount(el, ctx) {
    app?.unmount()
    app = null
  },
})
```

`ctx` (new object per mount):

| Member | Meaning |
|---|---|
| `ctx.version` | contract version of the host |
| `ctx.key` | the page key |
| `ctx.components` | `Autocomplete`, `Button`, `Checklist`, `Dialog`, `Link`, `TextEditor`: the CRM's own controls. **Use them instead of `<input>`, `<select>`, `<textarea>`** so the fixes of the fork (no sideways scroll, translated status labels, icon rules, compact editor) reach the page |
| `ctx.call(method, args)` | frappe-ui `call`: whitelisted method of your app |
| `ctx.__(text, replace, context)` | translation (the CRM's catalog and Translation records) |
| `ctx.theme` | `'light'` / `'dark'` (read when you need it) |
| `ctx.createApp(root, props)` | Vue app with FrappeUI, pinia, router, translations, `$dialog`, `$socket` and the global components installed |
| `ctx.kind` | `'settings'` for a Settings page, `'record-tab'` for a record tab (section 4) |
| `ctx.setDirty(true/false)` | Settings page: unsaved edits, the dialog then ignores clicks outside it. Released automatically when the page goes away. A record tab has no such dialog: the call is accepted and blocks nothing |

### 1.3 Rules for the page source (guarded)

* Every `<Button>` with a caption has an icon (rule 14): `tests/unit/buttonIconGuardExtensions.test.js`.
* No raw `<input>` / `<select>` / `<textarea>` (a file picker `type="file"` is fine) and only the
  `frappe-ui` names in `HOST_FRAPPE_UI_NAMES` may be imported:
  `tests/unit/extensionSourceGuard.test.js` scans `platform_customize/frontend/src/crm_settings_pages/`
  (keep the page sources there).
  The scanner reads each `import` statement on its own, so a `vue` import may sit above the `frappe-ui` one.
* No sideways scroll (rule 13): `e2e/tests/horizontal-scroll.spec.ts` walks every Settings page
  at runtime, including these (it waits while `data-extension-state="loading"`).
* Styling: the host CSS variables and Tailwind classes the CRM itself uses are available. Classes the
  CRM does not use are not generated: ship them in `css_url` (Tailwind **without preflight**, the
  frappe-ui preset for the same tokens).
* Texts: `ctx.__()` / `_()` with a Hungarian entry in the app's locale or `platform_translations`.
* Wrap long text (`min-w-0`, `break-words`); give the root `p-8` like the built-in pages.

### 1.4 Failure behaviour (D27)

| Situation | Result |
|---|---|
| hook raises / returns garbage / descriptor invalid | logged in the Error Log, that entry skipped, the others stay |
| bundle or `css_url` cannot be loaded | script: error card with "Try again" (a failed load is never cached); stylesheet: console warning, page shown unstyled |
| bundle did not register its key, `mount` throws | error card, `unmount` + cleanup, the rest of Settings keeps working |
| bundle built for a newer contract than the CRM provides | error card "built for a newer version of the CRM" |
| `unmount` throws | warned in the console, leaving the page still works |
| the user leaves the page while it loads | the bundle is never mounted |

---

## 2. Rename follow-up and "where used"

### 2.1 What the fork does by itself (`crm/utils/rename_follow.py`)

`rename_doc` rewrites Link and Dynamic Link columns. For `CRM Lead Status`, `CRM Deal Status` and
`CRM Communication Status` the hook `after_rename` additionally follows:

* **Saved views** (`CRM View Settings`): `filters` (dict and list form; `=`, `!=`, `in`, `not in`,
  plain values and lists; never LIKE patterns) of every field that links to the status DocType
  (custom fields too), and the `kanban_columns` of views whose `column_field` is such a field. A merge
  joins the two columns (target stays, cards appended, shown if either was shown) and removes duplicate
  filter values. A view whose JSON is broken is left alone and reported.
* **Translation records**: rows with the status DocType as context are moved to the new name (on a
  merge the target's translation wins and the duplicate is deleted); rows **without** context are copied,
  never moved (they may serve another text).

It runs for every rename (settings page, Desk, REST). Each step has its own savepoint: a failing step
is rolled back, logged and announced to the person who renamed (orange alert); the rename itself is
not undone. A comment on the status tells what was followed.

Not touched, only listed by `get_where_used`: scripts and conditions that spell the name as quoted text.

### 2.2 Display translation of status names

`statusFilterLabel(doctype, name, __)` (`src/components/ConditionsFilter/statusFilter.js`): a
Translation record whose **context is the status DocType** translates any status name; the shipped
vocabulary ("New", "Won", ...) is also translated without context; a custom name is never translated
through the context-less catalog. The stored value (the ID) never changes.

### 2.3 `crm.api.where_used.get_where_used(doctype, name)`

Whitelisted, needs read access to the record. Answer:

```
records       Link / Dynamic Link references [{doctype, label, count, names[<=10], fields}] (Frappe follows them on rename)
views         saved views that hold the name [{name, label, dt, type, user, places: [filters|kanban_columns]}]
translations  {with_context, without_context}
text_places   scripts/conditions that quote the name [{doctype, label, count, names, more}]
extensions    rows from providers (below)
in_use        anything beyond plain links depends on the name
```

Counts are shown for doctypes the user cannot read (names are not): the merge decision must not depend
on what this user may see.

`records` holds every DocType with a Link or Dynamic Link field (its own or of a child table) that holds
the name, each document counted once, whichever field holds it; `fields` names the fields. Single
DocTypes are not listed. A provider therefore never adds documents for a Link or Dynamic Link field:
the confirmation number would count them twice.

### 2.4 Provider hook `crm_where_used`

For references the fork cannot see, such as a status name stored in a plain field of an Automation
Flow or a Status Check:

```python
crm_where_used = ["my_app.where_used.status_places"]

def status_places(doctype, name):
    if doctype not in ("CRM Lead Status", "CRM Deal Status"):
        return []
    return [{"label": _("Automation flows"), "doctype": "Automation Flow", "count": 2, "names": ["AUTO-00001", "AUTO-00002"]}]
```

Rows without a label or count are ignored; a provider that raises is logged and skipped, the rest of the
answer is still given. The Statuses page (section 3) shows these rows in the merge confirmation and
counts them in the number the manager has to confirm; a status that a provider reports is never deleted,
only merged.

---

## 3. Statuses page and the merge event (`crm_status_merged`)

Settings > System Configuration > **Statuses** (`frontend/src/components/Settings/Statuses/`, API
`crm.api.status_settings`) edits the Lead and Deal statuses. It is a native page of the fork: no other
app is needed, and nothing in it is client data.

| Action | What happens |
|---|---|
| drag a row | `Position` of every status becomes 1..n (the kanban column order); saved kanban boards nobody arranged by hand follow, hand-arranged boards keep their order |
| colour, type, probability | saved at once (`update_status`); the first status (where new records start) cannot be Won/Lost |
| add | at the end of the list, a visible column on every saved kanban board |
| rename | `rename_doc`; records, boards, views, translations follow (section 2); other apps follow through their own `after_rename` hooks |
| **Move records to...** (merge) | confirmation dialog lists every reference (records, saved views, translations, rows of `crm_where_used` providers, scripts that spell the name in text); the manager confirms **the number it shows** (`expected_count`): the server refuses and moves nothing when the number changed meanwhile. One transaction. Comment on the target (who, how many), then the event below |
| delete | only an unused status (no records, nothing a provider reports); its column leaves the boards |
| repair boards | `reconcile_kanban_views`: missing columns added, columns of deleted statuses dropped (idempotent) |

Who may do what: **the permissions of the status doctype and nothing else** (no role name is built in). A user
who may write `CRM Lead Status` / `CRM Deal Status` is a manager of the statuses; the API also needs the
create / delete right for adding / deleting (never bypassed). The page is hidden from everybody else (see 1.1),
and the API still serves a plain read of the list (without usage counts). The DocPerm is the real protection,
also over REST and the Desk: to make a Sales User read-only, ship a Custom DocPerm (client data, kept outside
the app).

The doc hooks of the status doctypes keep the boards in step for changes made elsewhere (Desk, REST):
`after_insert` adds that one column, `on_trash` drops that one column, a changed `position` re-orders the
unarranged boards. Rename/merge: `crm.utils.rename_follow`. A board that cannot be updated is logged, never
blocks the save.

### `crm_status_merged`

```python
crm_status_merged = ["my_app.status_events.status_merged"]

def status_merged(doctype, old, target, summary):
    # summary: {"doctype", "old", "target", "records", "views": [...], "user", "hook_failures"?}
    # e.g. notify the roles the client chose; the merge is already done and stays done
```

Called once per merge, after the transaction work. A hook that raises is logged in the Error Log and
announced to the manager (orange alert, `hook_failures` in the answer); it does not undo the merge.

---

## 4. Record tabs (`crm_record_tabs`)

Extra tabs on the **Lead**, **Deal** and **Contact** pages (next to Activity, Emails, Data ...), for data that
belongs to the record but not to the CRM itself (for example a media gallery). It uses the same
loader, the same bundle contract (1.2), the same `ctx.components` and the same failure rules (1.4)
as the Settings pages; only the registration and two members of `ctx` differ.

The tabs show on the desktop pages and on the phone pages (`MobileLead`, `MobileDeal`, `MobileContact`) alike: all pass their tab list
through `withExtensionTabs` (`composables/useRecordTabs.js`); `tests/unit/recordTabsPages.test.js` guards it.

```python
# hooks.py of the other app
crm_record_tabs = ["my_app.crm_pages.record_tabs"]

# my_app/crm_pages.py
def record_tabs():
    return [
        {
            "key": "site-media",                          # required, [A-Za-z0-9_-], unique; the bundle registers with it
            "label": _("Site"),                           # required, already translated (_())
            "bundle_url": "/assets/my_app/crm_tabs/site_media.js",  # required, /assets/... or https://
            "icon": "lucide-image",                       # optional, default "puzzle"
            "doctypes": ["CRM Lead", "CRM Deal"],         # optional, default Lead and Deal; "Contact" only when named
            "after": "data",                              # optional: `value` of the built-in tab to follow (default: end)
            "css_url": "/assets/my_app/crm_tabs/site_media.css",    # optional
            "contract": 1,                                # optional
            "roles": ["Some Role"],                       # optional: default everybody who can open the record
        }
    ]
```

* `crm/utils/record_tabs.py` validates like the Settings pages (invalid = logged and skipped, first
  duplicate key wins) and puts the list into `window.extensions.record_tabs`; the browser checks again
  (`src/extensions/recordTabs.js`) and refuses a key of a built-in tab (`activity`, `emails`, `comments`,
  `data`, `calls`, `tasks`, `notes`, `attachments`, `whatsapp`, `quotations`). No registration = the key is
  absent = the stock record pages.
* The bundle registers with `register(key, { mount(el, ctx), unmount(el, ctx) })`; a bundle may register
  several keys (a record tab **and** a Settings page); the keys must differ.
* `ctx.record = { doctype, name }` is the record the tab shows; when the user opens another record the
  tab is unmounted and mounted again with the new `ctx` (no live update). `ctx.kind` is `'record-tab'`.
* The tab fills the area under the tab strip; the CRM shows no header or "New" button there, the tab
  brings its own. Give it a root with `min-w-0`, wrap long text and scroll inside (rule 13).
* `roles` only decides who **sees** the tab; the bundle's API must check read / write permission on the
  record itself.
* Source rules (1.3) apply: icons on captioned buttons, host components, no sideways scroll.
* **Tab bar overflow.** The tab bar (`components/RecordTabs.vue`) never cuts a tab off: tabs that do not fit the width go
  to a "…" menu (icon + label); the selected tab always stays in the bar. Any number of extension tabs is fine; put the
  most important ones early (`after`). Pure logic: `utils/tabOverflow.js`, tests `tests/unit/tabOverflow.test.js`.
* A tab that fails to load shows an error card with "Try again" inside the tab; the record page and the
  other tabs keep working. Tests: `tests/unit/extensionRecordTabs.test.js`, `crm/tests/test_record_tabs_unit.py`,
  `crm/tests/test_settings_pages_boot.py` (`TestRecordTabsBoot`).

---

## 5. Quotations on a Lead, accepted quotation, copying a Lead

Three generic, switchable features; with the settings left as they are the CRM behaves as before.

### 5.1 Quotations on a Lead (setting `Quotations belong to` of ERPNext CRM Settings)

`Deal` (default, the original behaviour), `Lead` or `Both`. `Lead` / `Both` need ERPNext on the same site (a
remote ERPNext keeps the Deal-only behaviour; saving `Lead` for a remote site is refused). The code is
`crm/integrations/erpnext/lead_quotations.py`.

- A lead quotation is a stock ERPNext Quotation with `quotation_to = "CRM Lead"`, `party_name` = the lead and
  the Custom Field `crm_lead` (next to `crm_deal`); the optional Custom Field `crm_variant` tells quotations of
  the same request apart; a revision is the stock `amended_from`. The fields are created when the setting is
  saved with `Lead` / `Both`. Nothing in ERPNext is changed; two hooks cover what it does not know about a
  CRM Lead: the `validate` hook of Quotation (customer name, `crm_lead`) and the replacement of
  `erpnext.accounts.party.get_party_details` through `override_whitelisted_methods` (ERPNext fails with an SQL
  error for an unknown party type; every other party type is passed to ERPNext unchanged).
- API: `get_quotation_gates()` (per doctype `view` = the Quotations tab, `create` = the Create Quotation
  button, `problem` = a half-set-up integration, e.g. the `crm_lead` field is missing, which the tab says out
  loud), `get_record_quotations(doctype, name)` (a Deal also lists the quotations of its lead; every row says
  `accepted` and `from_lead`), `get_lead_quotation_url(crm_lead)`. The tab, the realtime event
  (`crm_quotation_update` with `crm_lead` / `crm_deal`) and the Create Quotation Form Script
  (`Create Quotation from CRM Lead`, with an icon) exist for the Lead page too. A Deal has the Create
  Quotation button only while quotations belong to Deals (`Deal` / `Both`).
- Converting the lead (`convert_to_deal`) tags its quotations with the new deal (`crm_deal`) and records the
  accepted quotation on the deal: Custom Fields `accepted_quotation` (Link to Quotation, so the link check
  protects it from deletion; cancelling it stays possible), `accepted_quotation_total`,
  `accepted_quotation_currency` (the price at the time). The accepted one is the quotation passed as
  `accepted_quotation` in the deal values (validated before anything is created: it must belong to the lead,
  be submitted and open (not draft, cancelled, lost or expired) and not be on another deal; the convert dialog offers a picker) or, when there is exactly
  one live submitted quotation, that one. A failed carry-over never blocks the conversion: it is rolled back as
  a whole, goes to the Error Log, to a comment on the deal and to the user's screen, and the Deal tab then lists
  the lead's quotations through the lead link. Who else is told (D27): the roles and users named in
  `ERPNext CRM Settings` (`quotation_carry_notify_roles` / `quotation_carry_notify_users`, picked on the ERPNext
  settings page) get a notification with the reason, in their own language; nobody is named by default. A
  notification that fails is logged and never breaks the conversion. The accepted quotation (API `accepted_quotation`)
  must be submitted and still open (not a draft, lost or expired one).

### 5.2 Copying a Lead (settings `Allow Copying a Lead` and `Fields Asked When Copying` of FCRM Settings)

`crm.api.lead_copy.copy_lead(lead, changes)` (logic in `crm/utils/lead_copy.py`) creates a new Lead with the
data of the source and none of its history: its own initial status and SLA, no status log, responses, lost
reason, conversion or external sync ids, the `no_copy` fields empty, the product rows copied. The new `copied_from` field
(Link to CRM Lead, read only) records the source. A lead with copies cannot be deleted
(Frappe's link check; the copies keep their mark). The fields listed in the setting are asked in the Copy
dialog (picked from the fields of the Lead) and may differ from the source; no other field can be changed. All
or nothing. A listed field that was removed from the Lead is skipped and reported, never an error.

**Contract for other apps:** the copy is inserted with `doc.flags.in_copy = True` and `copied_from` already set.
Customer-facing automation must not repeat for a copy: an Automation Flow filter `copied_from is not set`
keeps a flow away from it (the field is set at insert, so `Doc Created` flows see it), and hooks may test
`doc.flags.in_copy`. The Lead's own `after_insert` does (no second website enrichment).

---

## 6. Head scripts (`crm_head_scripts`)

Same contract as `crm_head_stylesheets` (collector: `crm/utils/head_stylesheets.py`). Each entry is a dotted
path to a `callable() -> list[str]` of URLs; order is kept, duplicates are dropped. Only site-local paths
(`/...`, not `//...`) and `https://` URLs without whitespace, quotes, backslashes or angle brackets are kept; anything
else is ignored. A hook that fails to import, raises or returns a non-list is logged (`CRM head script failed: <path>`)
and skipped; the page always renders. `crm.html` renders each URL as `<script src="..." defer></script>` after the
head stylesheets; there is no inline code. Return `[]` to load nothing for the current user. With no app
registering the hook the page is byte-identical to before.

```python
# hooks.py of the other app
crm_head_scripts = ["my_app.crm_head.scripts"]

# my_app/crm_head.py
def scripts():
    if not tracking_enabled_for(frappe.session.user):
        return []
    return ["/assets/my_app/js/loader.js?v=1"]
```

---

## 7. Record header actions of a Form Script (`actions`)

A CRM Form Script (or the page customisation) adds buttons to the Lead / Deal header with `this.actions.push({ label, icon, onClick,
... })`. The header keeps at most three of them as buttons and moves the rest into a "…" menu (icon + label), on the phone
all of them. Optional keys for the app that adds actions: `priority` (number, lower = stays visible first, default 0),
`secondary: true` (= priority 100, goes to the menu first), `tooltip`, `theme`, `variant`, `badge`. Below 1600 px the buttons are
icon only; a status-bearing one keeps its compact state as text next to the icon: `badge` (string, up to 8 characters), else the first short
`(…)` part of its label (`Check (0/1) → Next` shows `0/1`). Full contract:
`.pi/feats/form-scripting/ui-actions-contract.md` section 2. An action never has to know the width of the screen.

---

## 8. What a Lead or Deal is called, and how money reads

**Record title.** A Deal made from a Lead has no Organization, so its header, list and kanban card used to show the record id. The title is
now the first non-empty entry of a chain: the DocType's `title_field`, then its `search_fields` (both are set in Customize Form, nothing
to add in an app), then the generic defaults of `crm/utils/record_title.py` (`DEFAULT_FALLBACK_FIELDS`: Deal: organization,
organization_name, lead_name, first + last name, email; Lead: lead_name, first + last name, organization, email), then the id. A field the DocType
no longer has drops out of the chain. The chain is delivered in the boot key `record_title_fields`; the frontend reads it with
`recordTitle(doc, doctype, titleField, fallbackId)` (`frontend/src/utils/recordTitle.js`) and `get_data` fetches the chain's fields for list rows and
kanban cards without changing the view's saved `rows`.

**Currency.** The boot key `currency_formats` carries the symbol, side (`symbol_on_right`) and number format of every enabled Currency (what Desk reads from
the Currency documents). `formatCurrency` prints `Ft 0,00` (or `0,00 Ft`), falls back to the currency code when the symbol is empty, prints no symbol when
System Settings hides currency symbols, and uses the browser's symbol only for a currency the boot does not list. Dashboard number cards get the same
prefix or suffix from `get_base_currency_affixes()`.

## 9. Menu items (`crm_sidebar_items`)

A hook path is a `callable() -> list[dict]`: `{"key": "calendar", "label": _("Calendar"), "icon": "lucide-calendar-days",
"tooltip": "..."}` (`key` and `icon` match `[A-Za-z0-9_-]+`; the label comes translated). The items follow Notifications in the
sidebar. A click only dispatches `window` event `crm:sidebar-item` with `detail.key`: the app reacts with its own script
(`crm_head_scripts`, section 6). The hook decides who gets the item; the app's API checks permissions itself.

Helpdesk has the same as `helpdesk_sidebar_items` (event `helpdesk:sidebar-item`; `icon` is a name its views use).
