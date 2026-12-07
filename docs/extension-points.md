# Extension points for other apps

The CRM fork stays generic and standalone (decision D26): nothing here is client data, and with no
other app installed the CRM behaves exactly as before. Other apps (today `platform_customize`)
plug in through the hooks below. Every hook is read at boot / request time, a broken extension is
logged and skipped, and the rest of the CRM keeps working.

| Hook (in the other app's `hooks.py`) | Purpose | Section |
|---|---|---|
| `crm_boot_extensions` | extra boot data (`window.extensions.*`), e.g. the "Report an issue" entry | existing |
| `crm_head_stylesheets` | stylesheets after the CRM CSS (theme) | existing |
| `crm_settings_pages` | pages in the CRM **Settings** dialog | 1 |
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
            "roles": ["Sales Manager", "System Manager"], # optional, default exactly this
        }
    ]
```

* `crm/utils/settings_pages.py` validates every descriptor, drops the invalid ones (logged), keeps
  the first of a duplicate key, filters by the user's roles and puts the list into
  `window.extensions.settings_pages`. No page registered = the key is absent = stock dialog.
* `roles` only decides who **sees** the page. The page's own API (whitelisted methods) must check
  permissions again; the server never trusts the hidden sidebar entry.
* A page of a group that is closed to non-managers is still shown to the roles you list; that group
  then contains only such pages.
* The browser checks the descriptor again (`src/extensions/settingsPages.js`); a key that a
  built-in page already uses is refused.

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
| `ctx.setDirty(true/false)` | unsaved edits: the Settings dialog then ignores clicks outside it. Released automatically when the page goes away |

### 1.3 Rules for the page source (guarded)

* Every `<Button>` with a caption has an icon (rule 14): `tests/unit/buttonIconGuardExtensions.test.js`.
* No raw `<input>` / `<select>` / `<textarea>` (a file picker `type="file"` is fine) and only the
  `frappe-ui` names in `HOST_FRAPPE_UI_NAMES` may be imported:
  `tests/unit/extensionSourceGuard.test.js` scans `platform_customize/frontend/src/crm_settings_pages/`
  (keep the page sources there).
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

Who may do what: the page and the API need a manager role (`System Manager`, `Sales Manager`) **and** the
DocPerm of the status doctype (create / write / delete); neither is bypassed. Everyone with read access sees
the list read-only (without usage counts). To really stop a Sales User from renaming or deleting a status by
REST, take the DocPerm away (client data, kept outside the app).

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
