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
| `disabled` | bool | greyed out |
| `onClick` | function | as before: `({ data, close, validate })` |

Dialog option `actionsLayout`:

- `row` (default): one row that wraps instead of scrolling. Left group at the left edge, right group at the right edge.
  Inside a group the order is the one the script gave, except that **`variant: 'solid'` actions go last** of their group
  (the main action is at the far right, even when the script lists it first).
- `column`: the old look, one full-width button per line, in the script's order.

The default buttons (`submitLabel`, `cancelLabel`) follow the same rule: Cancel left, Submit right, both with icons.

Pure functions (unit tested): `utils/formDialogActions.js` (`normalizeDialogAction`, `layoutDialogActions`).

## 2. Header actions (`CustomActions`)

The buttons a Form Script adds to the page header (`actions: [...]` of a form class).

| Key | Meaning |
|---|---|
| `label`, `icon`, `onClick(close)` | as before; `icon` falls back to the table icon of the label, then to a generic icon |
| `tooltip` | help text; default is the label |
| `secondary` | `true`: when the header is narrow the action moves to the "…" menu |
| `group`, `buttonLabel`, `items`/`options` | as before; the dropdown button of a group takes `buttonIcon` (default `lucide-list`) |

Responsive rule (window width, `WIDE_HEADER_MIN_WIDTH` = 1600 px):

- wide (≥ 1600): icon + label for every action;
- narrower: icon only with a tooltip; `secondary` actions are listed in the "…" menu (label + icon there);
- mobile view: every action is in the "…" menu (as before).

Pure functions (unit tested): `utils/customActions.js` (`planHeaderActions`, `planGroupButton`).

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
