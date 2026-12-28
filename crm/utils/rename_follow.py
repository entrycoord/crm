# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Follow the rename (or merge) of a status through the places Frappe's `rename_doc` cannot reach.

`rename_doc` rewrites every Link and Dynamic Link column. What it does not touch:

* the JSON of the saved list / kanban views (`CRM View Settings.filters`, `.kanban_columns`)
* the widget filters inside the saved Home layouts (`CRM Dashboard.layout`)
* the `Translation` records that translate the status name

`follow_status_rename` is registered as `after_rename` for the status doctypes (hooks.py), so
it runs for every rename: the Statuses settings page, the Desk and a plain REST call alike.
Text that cannot be rewritten safely (scripts, notification conditions, ...) is only reported by
`crm.api.where_used.get_where_used`, never changed.
"""

import json

import frappe
from frappe import _

VIEW_DOCTYPE = "CRM View Settings"
HOME_LAYOUT_DOCTYPE = "CRM Dashboard"

# Filter operators whose value is a status name (or a list of them). LIKE patterns, numbers,
# dates and "is set" never carry a status name, so they are left alone.
_VALUE_OPERATORS = ("=", "!=", "in", "not in")
_ANY_OPERATOR = (
	"=",
	"!=",
	"in",
	"not in",
	"like",
	"not like",
	"between",
	"is",
	">",
	"<",
	">=",
	"<=",
	"timespan",
	"descendants of",
	"ancestors of",
	"not descendants of",
	"not ancestors of",
)


# --- pure helpers (no database) ------------------------------------------------------------


def _dedupe(values: list) -> list:
	seen = []
	for value in values:
		if value not in seen:
			seen.append(value)
	return seen


def _is_operator_pair(value) -> bool:
	return (
		isinstance(value, list)
		and len(value) == 2
		and isinstance(value[0], str)
		and value[0].lower() in _ANY_OPERATOR
	)


def _replace_value(value, old: str, new: str):
	"""``(new_value, changed)`` for a filter value: a name, a list of names or ``[operator, value]``."""
	if isinstance(value, str):
		return (new, True) if value == old else (value, False)
	if _is_operator_pair(value):
		operator, inner = value
		if operator.lower() not in _VALUE_OPERATORS:
			return value, False
		inner, changed = _replace_value(inner, old, new)
		return [operator, inner], changed
	if isinstance(value, list):
		replaced = [_replace_value(item, old, new) for item in value]
		changed = any(flag for _item, flag in replaced)
		items = [item for item, _flag in replaced]
		return (_dedupe(items) if changed else value), changed
	return value, False


def rename_in_filters(raw, fieldnames: set[str] | list[str], old: str, new: str) -> str | None:
	"""The ``filters`` JSON of a view with `old` replaced by `new` in the values of `fieldnames`.

	Returns None when nothing changed. Raises ValueError for JSON that is not a filter set.
	Both shapes the CRM stores are understood: ``{field: value | [operator, value]}`` and the
	Frappe list form ``[[field, operator, value], [doctype, field, operator, value]]``.
	"""
	fieldnames = set(fieldnames)
	filters = _load_json(raw)
	changed = False

	if isinstance(filters, dict):
		for field in list(filters):
			if field in fieldnames:
				filters[field], was = _replace_value(filters[field], old, new)
				changed = changed or was
	elif isinstance(filters, list):
		for condition in filters:
			if not isinstance(condition, list) or len(condition) not in (3, 4):
				continue
			offset = 1 if len(condition) == 4 else 0
			if condition[offset] not in fieldnames:
				continue
			operator, value = condition[offset + 1], condition[offset + 2]
			if not isinstance(operator, str) or operator.lower() not in _VALUE_OPERATORS:
				continue
			condition[offset + 2], was = _replace_value(value, old, new)
			changed = changed or was
	elif filters is not None:
		raise ValueError("filters is neither an object nor a list")

	return json.dumps(filters) if changed else None


def rename_in_kanban_columns(raw, old: str, new: str) -> str | None:
	"""The ``kanban_columns`` JSON of a view with the column `old` renamed to `new`.

	When the view already has a column `new` (a merge) the two become one: the target's column
	stays, the cards listed in the old one are appended to its order, and it is shown if either
	was shown. Returns None when the view has no column `old`.
	"""
	columns = _load_json(raw)
	if columns is None:
		return None
	if not isinstance(columns, list):
		raise ValueError("kanban_columns is not a list")

	columns = [dict(column) if isinstance(column, dict) else column for column in columns]
	names = [column.get("name") if isinstance(column, dict) else None for column in columns]
	if old not in names:
		return None

	result = []
	target = columns[names.index(new)] if new in names else None
	for column in columns:
		if not isinstance(column, dict) or column.get("name") != old:
			result.append(column)
			continue
		if target is None:
			column["name"] = new
			result.append(column)
			continue
		order = list(target.get("order") or [])
		cards = [card for card in column.get("order") or [] if card not in order]
		if cards:
			target["order"] = order + cards
		if target.get("delete") and not column.get("delete"):
			target["delete"] = False
	return json.dumps(result)


def rename_in_home_layout(raw, fields_of, old: str, new: str) -> str | None:
	"""The ``layout`` JSON of a saved Home layout with `old` replaced in the filters of its widgets.

	`fields_of` gives the filter fields that hold the status for a widget's "Lead", "Deal" or "Both"
	setting. Returns None when nothing changed. Raises ValueError for JSON that is not a widget list.
	"""
	layout = _load_json(raw)
	if layout is None:
		return None
	if not isinstance(layout, list):
		raise ValueError("layout is not a list")

	changed = False
	for item in layout:
		config = item.get("config") if isinstance(item, dict) else None
		if not isinstance(config, dict) or not config.get("filters"):
			continue
		filters = rename_in_filters(config["filters"], fields_of(config.get("doctype") or "Both"), old, new)
		if filters is not None:
			config["filters"] = json.loads(filters)
			changed = True
	return json.dumps(layout) if changed else None


def _load_json(raw):
	if raw in (None, ""):
		return None
	if not isinstance(raw, str):
		return raw
	return json.loads(raw)


# --- views -----------------------------------------------------------------------------------


def status_link_fields(view_doctype: str, status_doctype: str) -> set[str]:
	"""Fields of `view_doctype` that link to the status doctype (custom fields included).

	An empty set when the DocType no longer exists: such a view cannot hold the status."""
	try:
		meta = frappe.get_meta(view_doctype)
	except Exception:
		return set()
	return {
		df.fieldname for df in meta.get("fields") if df.fieldtype == "Link" and df.options == status_doctype
	}


def _view_updates(view, link_fields: set[str], old: str, new: str) -> dict:
	updates = {}
	filters = rename_in_filters(view.filters, link_fields, old, new)
	if filters is not None:
		updates["filters"] = filters
	if view.column_field in link_fields:
		columns = rename_in_kanban_columns(view.kanban_columns, old, new)
		if columns is not None:
			updates["kanban_columns"] = columns
	return updates


def views_mentioning(status_doctype: str, name: str) -> list[dict]:
	"""The saved views that hold the status in a filter or as a kanban column."""
	probe = f"{name}\u0000"  # a name no view contains: only tells whether `name` is found
	found = []
	for view, link_fields in iter_status_views(status_doctype):
		try:
			places = list(_view_updates(view, link_fields, name, probe))
		except ValueError:
			continue
		if places:
			found.append(
				{
					"name": view.name,
					"label": view.label,
					"dt": view.dt,
					"type": view.type,
					"user": view.user,
					"places": places,
				}
			)
	return found


def iter_status_views(status_doctype: str):
	"""``(view, link_fields)`` of every saved view whose DocType has a field linking to the status doctype."""
	views = frappe.get_all(
		VIEW_DOCTYPE,
		fields=["name", "label", "dt", "type", "user", "column_field", "filters", "kanban_columns"],
	)
	link_fields_by_doctype = {}
	for view in views:
		if view.dt not in link_fields_by_doctype:
			link_fields_by_doctype[view.dt] = status_link_fields(view.dt, status_doctype)
		if link_fields_by_doctype[view.dt]:
			yield view, link_fields_by_doctype[view.dt]


def follow_in_views(status_doctype: str, old: str, new: str) -> dict:
	"""Rewrite `old` to `new` in every saved view. A view whose JSON is broken is left as it is
	and reported in ``skipped`` (never guessed at)."""
	updated, skipped = [], []
	for view, link_fields in iter_status_views(status_doctype):
		try:
			updates = _view_updates(view, link_fields, old, new)
		except ValueError:
			skipped.append(view.name)
			continue
		if updates:
			frappe.db.set_value(VIEW_DOCTYPE, view.name, updates)
			updated.append(view.name)
	return {"updated": updated, "skipped": skipped}


# --- Home layouts ----------------------------------------------------------------------------


def follow_in_home_layouts(status_doctype: str, old: str, new: str) -> dict:
	"""Rewrite `old` to `new` in the widget filters of every saved Home layout. A layout whose JSON is
	broken is left as it is and reported in ``skipped``."""
	from crm.fcrm.doctype.crm_dashboard.home_layout import HOME_PREFIX
	from crm.fcrm.doctype.crm_dashboard.home_widgets import DOCTYPES

	def fields_of(setting: str) -> set[str]:
		doctypes = DOCTYPES.get(setting, ())
		fields = set().union(*(status_link_fields(doctype, status_doctype) for doctype in doctypes))
		# a filter on leads and deals together stays when the same name is still a status of the other one
		return {f for f in fields if not _is_other_status(doctypes, f, status_doctype, old)}

	updated, skipped = [], []
	layouts = frappe.get_all(
		HOME_LAYOUT_DOCTYPE, filters={"name": ["like", HOME_PREFIX + "%"]}, fields=["name", "layout"]
	)
	for row in layouts:
		try:
			layout = rename_in_home_layout(row.layout, fields_of, old, new)
		except ValueError:
			skipped.append(row.name)
			continue
		if layout is not None:
			frappe.db.set_value(HOME_LAYOUT_DOCTYPE, row.name, "layout", layout)
			updated.append(row.name)
	return {"updated": updated, "skipped": skipped}


def _is_other_status(doctypes: tuple, fieldname: str, status_doctype: str, name: str) -> bool:
	for doctype in doctypes:
		df = frappe.get_meta(doctype).get_field(fieldname)
		if df and df.fieldtype == "Link" and df.options != status_doctype:
			if frappe.db.exists(df.options, name):
				return True
	return False


# --- translations ----------------------------------------------------------------------------


def translations_of(status_doctype: str, name: str) -> list[dict]:
	"""The Translation rows that translate the status name: those with the status doctype as
	context, and those without any context."""
	rows = frappe.get_all(
		"Translation",
		filters={"source_text": name},
		fields=["name", "language", "context", "translated_text"],
	)
	return [row for row in rows if (row.context or "") in ("", status_doctype)]


def follow_in_translations(status_doctype: str, old: str, new: str) -> dict:
	"""Make the translations of `old` available for `new`.

	* with the status doctype as context: moved (the status is the only thing they can mean);
	  if `new` already has a translation for that language and context it wins and the old
	  row is deleted (merge, or a translation prepared in advance)
	* without context: copied, never moved. Such a row may also serve another text with the
	  same words, so it stays; an existing translation of `new` is kept.
	"""
	existing = {
		(row.language, row.context or "")
		for row in frappe.get_all("Translation", filters={"source_text": new}, fields=["language", "context"])
	}
	moved = copied = dropped = 0
	for row in translations_of(status_doctype, old):
		context = row.context or ""
		taken = (row.language, context) in existing
		if context:
			if taken:
				frappe.delete_doc("Translation", row.name, ignore_permissions=True, force=True)
				dropped += 1
			else:
				doc = frappe.get_doc("Translation", row.name)
				doc.source_text = new
				doc.flags.ignore_permissions = True
				doc.save()
				moved += 1
		elif not taken:
			frappe.get_doc(
				{
					"doctype": "Translation",
					"language": row.language,
					"source_text": new,
					"translated_text": row.translated_text,
				}
			).insert(ignore_permissions=True)
			copied += 1
		existing.add((row.language, context))
	return {"moved": moved, "copied": copied, "dropped": dropped}


# --- the hook --------------------------------------------------------------------------------


def follow_status_rename(doc, method=None, old=None, new=None, merge=False, *args, **kwargs):
	"""`after_rename` hook of the status doctypes (see hooks.py).

	Each step runs in its own savepoint. A step that fails is rolled back, logged in the Error
	Log and announced to the person who renamed, but the rename itself is not undone: the
	status is already renamed everywhere Frappe follows it, and a half-followed rename is
	reported loudly instead of being hidden (or blocking the rename).
	"""
	if not old or not new or old == new:
		return

	doctype = doc.doctype
	failed = []
	summary = {}
	steps = (
		("views", lambda: follow_in_views(doctype, old, new)),
		("home layouts", lambda: follow_in_home_layouts(doctype, old, new)),
		("translations", lambda: follow_in_translations(doctype, old, new)),
	)
	for step, run in steps:
		savepoint = f"crm_status_follow_{step.replace(' ', '_')}"
		try:
			frappe.db.savepoint(savepoint)
			summary[step] = run()
		except Exception:
			frappe.db.rollback(save_point=savepoint)
			failed.append(step)
			frappe.log_error(title=f"CRM status rename: {step} not followed ({doctype} {old} -> {new})")

	for step in ("views", "home layouts"):
		if broken := (summary.get(step) or {}).get("skipped"):
			skipped = ", ".join(str(name) for name in broken)
			failed.append(f"{step}: {skipped}")
			frappe.log_error(
				title=f"CRM status rename: {step} with broken JSON not changed ({doctype} {old} -> {new})",
				message=skipped,
			)

	_report(doc, summary, failed)


def _report(doc, summary: dict, failed: list[str]):
	views = sum(len((summary.get(step) or {}).get("updated") or []) for step in ("views", "home layouts"))
	translations = summary.get("translations") or {}
	translation_count = sum(translations.get(key, 0) for key in ("moved", "copied", "dropped"))
	try:
		if views or translation_count:
			doc.add_comment(
				"Info",
				_("Status followed: {0} view(s) updated, {1} translation(s) moved or copied.").format(
					views, translation_count
				),
			)
		if failed:
			frappe.msgprint(
				_(
					"The status was renamed, but these could not be updated automatically: {0}. See the Error Log."
				).format(", ".join(failed)),
				indicator="orange",
				alert=True,
			)
	except Exception:
		pass  # reporting must not undo the rename
