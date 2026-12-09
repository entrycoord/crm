# UI contract for scripts: formDialog actions, header actions, Checklist field

> Status: implemented (slice G8 + fork part of B7). Generic and switchable: a script that
> uses none of the new keys keeps working. Meant to be adopted by apps that extend the CRM
> (for example `platform_customize`) without the CRM knowing about them.

Rule behind it (rule 14): **every button has an icon**; text-only buttons are for navigation
text only and there are none left in the CRM source (guard below).

## 1. `formDialog` actions

```js
formDialog({
  title: 'Checks',
  fields: [...],
  actionsLayout: 'row', // 'row' (default) | 'column'
  actions: [
    { label: 'Bypass', align: 'left', theme: 'red', icon: 'lucide-triangle-alert',
      onClick({ data, close, validate }) { ... } },
    { label: 'Save', icon: 'lucide-save', onClick(...) { ... } },
    { label: 'Move on', variant: 'solid', iconRight: 'lucide-arrow-right', onClick(...) { ... } },
  ],
})
```

| Key | Type | Meaning |
|---|---|---|
| `label` | string | English text (msgid); the dialog translates it with `__()` |
| `icon` | string | lucide name (`lucide-save`), shown left of the label. Missing: the table icon of the label (`utils/buttonIcons.js`), else `lucide-mouse-pointer-click`. An unknown name renders an empty slot, never an error |
| `iconRight` | string | icon right of the label (e.g. the arrow of a "next" button) |
| `iconOnly` | bool | show only the icon; the label becomes the tooltip and the accessible name |
| `tooltip` | string | help text on hover (translated) |
| `align` | `'left'` \| `'right'` | row layout: left group (danger / secondary) or right group (default) |
| `variant`, `theme` | string | as before (`solid`/`subtle`/`outline`/`ghost`; `red`/`green`/`blue`/`gray`) |
| `disabled` | bool \| function | greyed out; a function `(data) => boolean` is evaluated again whenever a field changes (e.g. `disabled: (data) => !data.note`). A function that throws leaves the button enabled and logs a console warning |
| `onClick` | function | as before: `({ data, close, validate })` |

Dialog option `actionsLayout`:

- `row` (default): one row that wraps instead of scrolling. Left group at the left edge, right group at the right edge.
  Inside a group the order is the one the script gave, except that **`variant: 'solid'` actions go last** of their group
  (the main action is at the far right, even when the script lists it first).
- `column`: the old look, one full-width button per line, in the script's order.

The default buttons (`submitLabel`, `cancelLabel`) follow the same rule: Cancel left, Submit right, both with icons.

Pure functions (unit tested): `utils/formDialogActions.js` (`normalizeDialogAction`, `layoutDialogActions`).

## 1b. `formDialog` hooks and the dialog handle (for scripts that react to the user)

```js
formDialog({
  title: 'Checks',
  fields: [{ fieldname: 'note', fieldtype: 'Data', onChange: ({ value }) => {} }],
  // ask before X / Escape / a click outside / the Cancel button throw the typed input away
  async confirmClose(data, dialog) {
    if (!data.note) return true
    return await askUser('Discard the note?')   // false keeps the dialog open
  },
  // after the user changed a field (the dialog's own, or the field's `onChange`)
  onChange({ fieldname, value, previous, data, dialog }) {
    if (fieldname === 'status') dialog.setValues({ note: '' })   // not a user change: no loop
  },
  // once, when the dialog is shown; keep `dialog` to refresh the dialog later
  onOpen(dialog) { loadItems().then((items) => dialog.update({ fields: toFields(items) })) },
  actions: [{ label: 'Save', disabled: (data) => !data.note, onClick({ data, close, validate, dialog }) {} }],
})
```

| Hook | Meaning |
|---|---|
| `confirmClose(data, dialog)` | `boolean \| Promise<boolean>`. Asked for every way **the user** leaves without an action: X, Escape, click outside, the Cancel button (`cancelLabel`). `false` keeps the dialog open; a second dismissal while the question is open is ignored. Not asked when an action calls `close()` or `dialog.close()` (that is deliberate). No hook = closes as before. **A hook that throws or rejects lets the dialog close** and logs a console warning: a broken script never traps the user |
| `onChange({ fieldname, value, previous, data, dialog })` | after the user changed a field. Dialog option and/or `onChange` of the field descriptor (both run). Array / object values count as changed only when their content changed. Values set through `dialog.setValues` are not user changes (a script can set values in `onChange` without looping). A callback that throws or rejects is a console warning |
| `onOpen(dialog)` | once, after the dialog is shown (also while the layout of a `doctype` dialog is still loading). A throw is a console warning |
| action `disabled: (data) => boolean` | see the table above |

The **dialog handle** (`onOpen`, and `dialog` in the arguments of action handlers, `confirmClose` and `onChange`):

| Method | Meaning |
|---|---|
| `getData()` | copy of the current values |
| `setValues(object)` | set values (silent for `onChange`) |
| `setError(text)` | show / clear (`''`) the red message under the fields |
| `update({ title, fields, tabs, actions, actionsLayout, submitLabel, cancelLabel })` | replace these options while the dialog is open; typed values stay; other keys are ignored |
| `close(result)` | close and resolve with `result` (omitted = the data; `null` = like cancel) |

Tests: `frontend/tests/unit/formDialogHooks.test.js` (mounts the dialog; every row above incl. the throwing hook).

## 1c. List scripts: `formDialog` and `toast` (bulk actions)

A list script (`setupList(context)`, CRM Form Script of view `List`) gets the same UI helpers as a form script, both in the
`context` of `setupList` and in the context passed to the `onClick` of a bulk action:

| Key | Meaning |
|---|---|
| `formDialog(options)` | the dialog of section 1 / 1b (fields, actions, hooks, handle) |
| `toast`, `createToast` | the script toast |
| `list`, `selections`, `unselectAll`, `call`, `$dialog`, `router` (`$socket` in `setupList`) | as before |

```js
function setupList(context) {
  return {
    bulk_actions: [
      {
        label: 'Approve with reason',
        async onClick({ selections, unselectAll, list, formDialog, toast, call }) {
          const data = await formDialog({ title: 'Reason', fields: [{ fieldname: 'reason', fieldtype: 'Text', reqd: 1 }] })
          if (!data) return
          await call('my_app.api.approve', { names: selections, reason: data.reason })
          toast.success('Done')
          unselectAll()
          list.reload()
        },
      },
    ],
  }
}
```

Failure policy: a list script that does not use the keys keeps working; a script that runs on an older CRM without
`formDialog` should check `if (!context.formDialog)` and not offer the action (as `platform_customize` does).
Tests: `frontend/tests/unit/listScriptHelpers.test.js` (mounts `ListBulkActions`; both contexts).

## 2. Header actions (`CustomActions`)

The buttons a Form Script adds to the page header (`actions: [...]` of a form class).

| Key | Meaning |
|---|---|
| `label`, `icon`, `onClick(close)` | as before; `icon` falls back to the table icon of the label, then to a generic icon |
| `tooltip` | help text; default is the label. Icon-only button: shown as `<label>: <tooltip>` |
| `badge` | compact state (string or number, up to 8 characters) kept visible as text next to the icon when the button is icon only. Default: the first short `(…)` part of the label (`Check (0/1) → Next` gives `0/1`, `Check incomplete (3)` gives `3`); none if the label has none |
| `theme` | `'gray'` (default) \| `'blue'` \| `'green'` \| `'red'`: colours the button, e.g. `theme: 'red'` for a warning badge such as "Check incomplete (2)". Anything else keeps the default look. In the "…" menu only `'red'` is kept (red text) |
| `variant` | `'subtle'` (default) \| `'solid'` \| `'outline'` \| `'ghost'`; anything else keeps the default |
| `secondary` | `true`: the action goes after every other one in the order below, so it lands in the "…" menu as soon as there are more actions than header slots |
| `priority` | number, lower = more important; default `0` (`secondary: true` counts as `100`). Actions are ordered by `priority`, equal ones keep the script's order |
| `group`, `buttonLabel`, `items`/`options` | as before; the dropdown button of a group takes `buttonIcon` (default `lucide-list`) |

Responsive rule (`utils/customActions.js`, one place for the whole header):

- **At most `MAX_VISIBLE_HEADER_ACTIONS` (3) action buttons stay in the header, at every width.** They are the first ones
  by `priority`; all others are entries of the "…" menu (icon + label, the same order). So a record header never grows
  with the number of scripts, the record name keeps its room, and nothing is cut off.
- Label rule: window width ≥ `WIDE_HEADER_MIN_WIDTH` (1600 px) = icon + label for **every** header button (script actions and
  the built-in Enrich button); narrower = icon + tooltip for all of them; a button with a `badge` keeps that short state text next to the icon (the full label is its tooltip and accessible name).
- mobile view: every action is in the "…" menu; the built-in Enrich button is an icon button in the same row.
- The actions of `document._actions` (page customisation) and `document.actions` (form class `this.actions`) are one list
  on the Lead and Deal pages (desktop and mobile): one "…" menu, one limit.
- A script that needs its action visible sets a low `priority` (e.g. `-1`); one that is only occasionally useful sets
  `secondary: true`.
- `this.getMeta(doctype)` of a form class resolves only when the meta is loaded (it used to return `undefined` when the
  page had not loaded it yet, e.g. on the phone pages, so scripts silently skipped their actions).

```js
actions: [
  { label: 'Check incomplete (2)', icon: 'lucide-triangle-alert', theme: 'red', onClick() { ... } },
]
```

Pure functions (unit tested): `utils/customActions.js` (`planHeaderActions`, `planGroupButton`), `utils/tabOverflow.js` (`planTabOverflow`).

## 3. `Checklist` field type

A field of `fieldtype: 'Checklist'` renders a list of ticks. Its value is an array; the control never mutates it and
emits a new array (so `data[fieldname]` holds the current state, ticks and notes included).

```js
{ fieldname: 'checks', fieldtype: 'Checklist', label: '1. Check', disabled: 0,
  // value, in `defaults` of formDialog (or the doc):
  // [{ key: 'item-a', label: 'Customer called', checked: 1, note: '<p>…</p>' },
  //  { key: 'item-b', label: 'Filled in automatically', checked: 1, disabled: 1,
  //    icon: 'lucide-zap', iconTooltip: 'Automatic' }] }
```

Item keys: `key` (else `name`, else the position), `label` (required, already translated), `checked`, `disabled`,
`icon` + `iconTooltip` (a badge without text, only the tooltip), `description` (one wrapped line under the label),
`note` (HTML of the small editor), `noteEnabled` (`false` hides the note arrow). Any other key of an item is kept as is, so
a script can carry its own data on the items (ids, snapshots).

- Long labels wrap (no horizontal scroll).
- The note opens under the item (arrow button, a dot marks an item that has a note). The editor is built **only when a
  row is first opened**; it is a compact one (bold, italic, strikethrough, link, colour; no images, no headings), at least
  3 lines high. It reports a change on blur.
- Failure policy: a value that is not an array, or items without a label, give fewer rows, never an error; if the editor
  cannot start the note is a plain text box and a console warning is written.
- The note is HTML from an editor: a server that stores it must sanitise it (scripts, link `rel`, length). The control does not.
- Unsaved notes: the dialog cannot know; a script that cares asks before closing (`onCancel`).

## Guards

| Rule | Guard |
|---|---|
| No captioned `<Button>` without an icon in the CRM source (and in `platform_customize/frontend/src` when it sits next to the app) | `frontend/tests/unit/buttonIconGuard.test.js`, `buttonIconGuardExtensions.test.js` (scanner: `tests/helpers/buttonIconScan.js`). The list of documented exceptions is empty and its length is pinned to 0 |
| The table icons exist | `tests/unit/buttonIcons.test.js` (every name is a lucide icon) |
| Row order, icon fallback, responsive plan, Checklist rows | `formDialogActions.test.js`, `customActions.test.js`, `checklist.test.js`, `checklistControl.test.js` |

Adding a button: write `iconLeft="lucide-…"` (a literal name, so Tailwind builds the class). Pick the icon from
`utils/buttonIcons.js` when the label is there, so the same words get the same icon everywhere.
