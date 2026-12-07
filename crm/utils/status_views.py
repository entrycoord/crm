# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Keep the kanban columns of the saved views in step with the status list.

A kanban view stores its columns as JSON (``CRM View Settings.kanban_columns``), a copy of the
status list taken when somebody first changed something in the view. Without this module a
status added later is a hidden column nobody finds, a deleted status stays as a dead column, and
the order a manager sets on the Statuses settings page never reaches the boards.

``reconcile_kanban_columns`` is the pure rule, ``reconcile_views`` applies it to every saved
kanban view whose column field links to the status doctype. The status doctypes call it from their
doc hooks (insert, delete, position change; see hooks.py), so a status changed in the Desk or by
REST is followed exactly like one changed on the settings page. Rename and merge are followed by
``crm.utils.rename_follow``.

A hook only does its own part (an insert adds that one column, a delete drops that one column, a
position change only re-orders), so it never rearranges a board for something else. The full
reconcile (every missing column added, every dead one dropped) is the repair the settings page offers.

The rule, per view:

* a column of a status that no longer exists is dropped
* a new status becomes a **visible** column, placed after the status that precedes it in the list
* when the view still shows the columns in the previous list order (nobody arranged them by hand)
  it follows the new order; a view that was arranged by hand keeps its order
* columns the user hid (``delete``), their card order and everything else stay as they are

Running it twice changes nothing. An empty status list changes nothing (a failed read must never
wipe the boards).
"""

import json

import frappe

from crm.utils.rename_follow import iter_status_views

VIEW_DOCTYPE = "CRM View Settings"
POSITION_FIELD = "position"
STATUS_DOCTYPES = ("CRM Lead Status", "CRM Deal Status")


# --- order of the list -----------------------------------------------------------------------


def status_order_by(status_doctype: str) -> str:
	"""``order_by`` of the status list as the kanban shows it: the Position column first,
	then the oldest (what the boards always used when the position was not looked at)."""
	try:
		if frappe.get_meta(status_doctype).has_field(POSITION_FIELD):
			return f"{POSITION_FIELD} asc, modified asc"
	except Exception:
		pass
	return "modified asc"


def status_order(status_doctype: str, exclude=()) -> list[str]:
	"""The status names in kanban order."""
	rows = frappe.get_all(status_doctype, fields=["name"], order_by=status_order_by(status_doctype))
	return [row.name for row in rows if row.name not in exclude]


def previous_status_order(doc) -> list[str]:
	"""The order the statuses had before `doc` got its new position (the saved one, not the list
	as it is now)."""
	before = doc.get_doc_before_save()
	old_position = before.get(POSITION_FIELD) if before else None
	if old_position is None:
		return status_order(doc.doctype)
	rows = frappe.get_all(
		doc.doctype, fields=["name", POSITION_FIELD, "modified"], order_by=status_order_by(doc.doctype)
	)
	for row in rows:
		if row.name == doc.name:
			row[POSITION_FIELD] = old_position
	rows.sort(key=lambda row: (row.get(POSITION_FIELD) or 0, str(row.modified)))
	return [row.name for row in rows]


def linked_status_doctype(view) -> str | None:
	"""The status doctype whose statuses are the columns of the kanban `view`, if its column
	field is a Link to one of them (the Lead and Deal statuses)."""
	try:
		field = frappe.get_meta(view.dt).get_field(view.column_field)
	except Exception:
		return None
	if field and field.fieldtype == "Link" and field.options in STATUS_DOCTYPES:
		return field.options
	return None


# --- the rule (pure) -------------------------------------------------------------------------


def _is_status_column(column) -> bool:
	return isinstance(column, dict) and isinstance(column.get("name"), str)


def reconcile_kanban_columns(
	raw,
	order: list[str],
	previous_order: list[str] | None = None,
	add: set[str] | None = None,
	drop: set[str] | None = None,
) -> str | None:
	"""The ``kanban_columns`` JSON of a view after the status list became `order`.

	`add` limits which missing statuses become a column and `drop` which dead columns leave
	(None = all of them, an empty set = none). Returns None when nothing has to change (or the
	view holds no saved columns: it then gets the default columns, which are in list order).
	Raises ValueError for JSON that is not a column list; such a view is left alone by the caller.
	"""
	if not order:
		return None
	if raw in (None, ""):
		return None
	columns = json.loads(raw) if isinstance(raw, str) else raw
	if columns is None:
		return None
	if not isinstance(columns, list):
		raise ValueError("kanban_columns is not a list")

	original = json.dumps(columns)
	valid = set(order)
	# entries that are not named columns are never guessed at: they stay where they are
	columns = [
		column
		for column in columns
		if not _is_status_column(column)
		or column["name"] in valid
		or (drop is not None and column["name"] not in drop)
	]

	named = [column for column in columns if _is_status_column(column)]
	names = [column["name"] for column in named]

	if previous_order is not None:
		shown_before = [name for name in previous_order if name in set(names)]
		if names == shown_before:
			wanted = [name for name in order if name in set(names)]
			by_name = {column["name"]: column for column in named}
			named_sorted = iter(by_name[name] for name in wanted)
			columns = [next(named_sorted) if _is_status_column(column) else column for column in columns]

	present = {column["name"] for column in columns if _is_status_column(column)}
	for position, status in enumerate(order):
		if status in present or (add is not None and status not in add):
			continue
		index = 0
		for earlier in reversed(order[:position]):
			if earlier in present:
				index = _index_of_column(columns, earlier) + 1
				break
		columns.insert(index, {"name": status})
		present.add(status)

	result = json.dumps(columns)
	return None if result == original else result


def _index_of_column(columns: list, name: str) -> int:
	for index, column in enumerate(columns):
		if _is_status_column(column) and column["name"] == name:
			return index
	return -1


# --- the saved views -------------------------------------------------------------------------


def reconcile_views(
	status_doctype: str,
	previous_order: list[str] | None = None,
	exclude=(),
	add: set[str] | None = None,
	drop: set[str] | None = None,
) -> dict:
	"""Apply `reconcile_kanban_columns` to every saved kanban view of the status.

	Returns ``{"updated": [...], "skipped": [...]}``. A view with broken JSON is skipped and
	reported, never rewritten.
	"""
	updated, skipped = [], []
	order = status_order(status_doctype, exclude=exclude)
	if not order:
		return {"updated": updated, "skipped": skipped}

	for view, link_fields in iter_status_views(status_doctype):
		if view.type != "kanban" or view.column_field not in link_fields:
			continue
		try:
			columns = reconcile_kanban_columns(view.kanban_columns, order, previous_order, add, drop)
		except ValueError:
			skipped.append(view.name)
			continue
		if columns is not None:
			frappe.db.set_value(VIEW_DOCTYPE, view.name, "kanban_columns", columns)
			updated.append(view.name)
	return {"updated": updated, "skipped": skipped}


def _safely(run, doc, what: str):
	"""A board that cannot be updated must never block saving or deleting a status: it is
	logged (and the settings page offers "reconcile views" to repair it). The work runs under a
	savepoint, so a failure half way leaves no board half updated."""
	savepoint = "crm_status_views"
	frappe.db.savepoint(savepoint)
	try:
		run()
	except Exception:
		frappe.db.rollback(save_point=savepoint)
		frappe.log_error(title=f"CRM status {what}: kanban views not updated ({doc.doctype} {doc.name})")


# --- doc hooks of the status doctypes (hooks.py) ---------------------------------------------


def status_inserted(doc, method=None, *args, **kwargs):
	"""`after_insert`: the new status is a visible column of every saved kanban view."""
	_safely(lambda: reconcile_views(doc.doctype, add={doc.name}, drop=set()), doc, "insert")


def status_deleted(doc, method=None, *args, **kwargs):
	"""`on_trash`: the column of the deleted status leaves every saved kanban view.

	A merge deletes the old status after `after_rename` has joined its column into the target's,
	so there is nothing left to drop for it."""
	_safely(
		lambda: reconcile_views(doc.doctype, exclude=(doc.name,), add=set(), drop={doc.name}), doc, "delete"
	)


def status_updated(doc, method=None, *args, **kwargs):
	"""`on_update`: a changed Position re-orders the views that were never arranged by hand."""
	if doc.flags.in_insert or not doc.has_value_changed(POSITION_FIELD):
		return
	_safely(
		lambda: reconcile_views(
			doc.doctype, previous_order=previous_status_order(doc), add=set(), drop=set()
		),
		doc,
		"update",
	)
