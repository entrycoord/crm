# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Where a record (a status, in practice) is used, before it is renamed, merged or deleted.

Three kinds of places are listed, because they behave differently when the record changes:

``records``      Link / Dynamic Link fields (records, child rows, settings of other apps): Frappe
                 follows a rename and refuses a delete, so this is what a merge will move
``views``        saved list / kanban views of the CRM: the fork's rename hook rewrites them
``translations`` Translation rows of the name: the rename hook moves them
``text_places``  scripts and conditions that mention the name as quoted text: nothing can
                 safely rewrite those, so they are only listed (D27: loud, never silent)
``extensions``   anything other apps add through the ``crm_where_used`` hook, e.g. status
                 checks or automation flows that keep the name in a plain field

A provider of the hook is a dotted path to ``callable(doctype, name) -> list[dict]`` where a dict
is ``{"label": str, "doctype": str | None, "count": int, "names": list[str]}``. A provider that
fails is logged and skipped; the rest of the answer is still given.
"""

import frappe
from frappe import _
from frappe.query_builder import Criterion
from frappe.query_builder.functions import Count

from crm.utils.rename_follow import translations_of, views_mentioning

# Linked doctypes that only record history about the document itself
IGNORED_LINKED_DOCTYPES = {
	"Comment",
	"Version",
	"Deleted Document",
	"Activity Log",
	"Document Follow",
	"Error Log",
}

# (doctype, text fields) whose code or conditions may spell out a status name
FREE_TEXT_PLACES = (
	("Server Script", ("script",)),
	("Client Script", ("script",)),
	("CRM Form Script", ("script",)),
	("Notification", ("condition", "subject", "message")),
	("Assignment Rule", ("assign_condition", "unassign_condition", "close_condition")),
)

NAMES_LIMIT = 10


@frappe.whitelist()
def get_where_used(doctype: str, name: str) -> dict:
	"""Everything that mentions the record `name` of `doctype`. Needs read access to the record."""
	frappe.has_permission(doctype, "read", doc=name, throw=True)

	records = _linked_records(doctype, name)
	views = _safe(lambda: views_mentioning(doctype, name), "views", doctype, name) or []
	translations = _safe(lambda: _translation_summary(doctype, name), "translations", doctype, name) or {
		"with_context": 0,
		"without_context": 0,
	}
	text_places = _safe(lambda: _text_places(name), "text places", doctype, name) or []
	extensions = _extension_places(doctype, name)

	return {
		"doctype": doctype,
		"name": name,
		"records": records,
		"views": views,
		"translations": translations,
		"text_places": text_places,
		"extensions": extensions,
		# something that is not just a Frappe-followed link depends on the name
		"in_use": bool(records or views or text_places or extensions),
	}


def _safe(run, what: str, doctype: str, name: str):
	"""A section that fails is logged and left empty; the other sections are still reported."""
	try:
		return run()
	except Exception:
		frappe.log_error(title=f"CRM where-used: {what} failed ({doctype} {name})")
		return None


def _translation_summary(doctype: str, name: str) -> dict:
	rows = translations_of(doctype, name)
	with_context = sum(1 for row in rows if row.context)
	return {"with_context": with_context, "without_context": len(rows) - with_context}


def _place(doctype: str, count: int, names: list[str], **extra) -> dict:
	# names only of records this user may read (record-level rules such as User Permissions
	# included); the count is shown anyway, because the decision (merge, delete) must not
	# depend on what this user is allowed to see
	names = [n for n in names if _may_read(doctype, n)] if frappe.has_permission(doctype, "read") else []
	return {"doctype": doctype, "label": _(doctype), "count": count, "names": names, **extra}


def _may_read(doctype: str, name: str) -> bool:
	try:
		return bool(frappe.has_permission(doctype, "read", doc=name))
	except Exception:
		return False


def _linked_records(doctype: str, name: str) -> list[dict]:
	rows = []
	for linked, holders in _link_fields(doctype).items():
		if linked in IGNORED_LINKED_DOCTYPES:
			continue
		try:
			meta = frappe.get_meta(linked)
			if meta.issingle or meta.is_virtual:
				continue
			count, names = _count_links(linked, holders, doctype, name)
		except Exception:
			frappe.log_error(title=f"CRM where-used: {linked} not counted ({doctype} {name})")
			continue
		if count:
			fields = sorted({fieldname for _table, fieldname, _doctype_fieldname in holders})
			rows.append(_place(linked, count, names, fields=fields))
	return sorted(rows, key=lambda row: row["label"])


def _link_fields(doctype: str) -> dict[str, list[tuple[str, str, str | None]]]:
	"""DocType -> every (table, fieldname, doctype fieldname) through which it can hold a `doctype` record.

	Not Frappe's `get_linked_doctypes`: that keeps one entry per DocType, so a second Dynamic Link field, a
	Link field beside a Dynamic Link or a second child table is not counted and a used record looks unused.
	"""
	from frappe.desk.form.linked_with import (
		get_custom_fields_of_existing_doctypes,
		get_parent_doctypes,
		remove_excluded_doctypes,
	)
	from frappe.model.dynamic_links import get_dynamic_link_map

	filters = [["fieldtype", "=", "Link"], ["options", "=", doctype]]
	links = frappe.get_all("DocField", filters=filters, fields=["parent", "fieldname"])
	links += get_custom_fields_of_existing_doctypes(filters, fields=["dt as parent", "fieldname"])
	links = [(row.parent, row.fieldname, None) for row in links]
	links += [(df.parent, df.fieldname, df.options) for df in get_dynamic_link_map().get(doctype, [])]

	# a child table holds the record for every DocType that embeds it
	parents = get_parent_doctypes({table for table, _, _ in links if frappe.get_meta(table).istable})
	holders = {}
	for table, fieldname, doctype_fieldname in links:
		for linked in parents.get(table, [table]):
			holders.setdefault(linked, []).append((table, fieldname, doctype_fieldname))
	return remove_excluded_doctypes(holders)


def _count_links(linked: str, holders: list, doctype: str, name: str) -> tuple[int, list[str]]:
	"""How many `linked` documents hold the record, each counted once, and the first of their names."""
	# frappe.qb, not get_all: counting needs an aggregate, and its string syntax differs per Frappe version
	criteria = {}
	for table_name, fieldname, doctype_fieldname in holders:
		table = frappe.qb.DocType(table_name)
		criterion = table[fieldname] == name
		if doctype_fieldname:
			criterion &= table[doctype_fieldname] == doctype
		criteria.setdefault(table_name, []).append(criterion)

	if list(criteria) == [linked]:
		table = frappe.qb.DocType(linked)
		criterion = Criterion.any(criteria[linked])
		total = frappe.qb.from_(table).select(Count("*")).where(criterion).run()[0][0]
		if not total:
			return 0, []
		rows = frappe.qb.from_(table).select(table.name).where(criterion).limit(NAMES_LIMIT).run()
		return total, [row[0] for row in rows]

	# several tables: the union of the documents found in each
	names = set()
	for table_name, table_criteria in criteria.items():
		table = frappe.qb.DocType(table_name)
		criterion = Criterion.any(table_criteria)
		if table_name != linked:
			criterion &= table.parenttype == linked
		column = table.name if table_name == linked else table.parent
		rows = frappe.qb.from_(table).select(column).distinct().where(criterion).run()
		names.update(row[0] for row in rows)
	return len(names), sorted(names)[:NAMES_LIMIT]


def _like(text: str) -> str:
	return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _text_places(name: str) -> list[dict]:
	quoted = [f'%"{_like(name)}"%', f"%'{_like(name)}'%"]
	rows = []
	for doctype, fields in FREE_TEXT_PLACES:
		try:
			if not frappe.db.exists("DocType", doctype):
				continue
			meta = frappe.get_meta(doctype)
			fields = [field for field in fields if meta.has_field(field)]
			if not fields:
				continue
			or_filters = [[field, "like", pattern] for field in fields for pattern in quoted]
			found = frappe.get_all(doctype, or_filters=or_filters, fields=["name"], limit=NAMES_LIMIT + 1)
		except Exception:
			frappe.log_error(title=f"CRM where-used: {doctype} not scanned ({name})")
			continue
		if found:
			count = len(found)
			rows.append(
				_place(doctype, count, [row.name for row in found][:NAMES_LIMIT], more=count > NAMES_LIMIT)
			)
	return rows


def _extension_places(doctype: str, name: str) -> list[dict]:
	rows = []
	for path in frappe.get_hooks("crm_where_used") or []:
		try:
			result = frappe.get_attr(path)(doctype, name)
			if not isinstance(result, list | tuple):
				raise TypeError(f"{path} returned {type(result).__name__}, expected list")
			for item in result:
				if not isinstance(item, dict) or not item.get("label") or not item.get("count"):
					continue
				rows.append(
					{
						"label": str(item["label"]),
						"doctype": item.get("doctype"),
						"count": int(item["count"]),
						"names": [str(n) for n in (item.get("names") or [])][:NAMES_LIMIT],
					}
				)
		except Exception:
			frappe.log_error(title=f"CRM where-used provider failed: {path}")
	return rows
