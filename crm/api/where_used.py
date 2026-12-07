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
	from frappe.desk.form.linked_with import get_linked_doctypes

	rows = []
	for linked, context in (get_linked_doctypes(doctype) or {}).items():
		if linked in IGNORED_LINKED_DOCTYPES:
			continue
		try:
			if frappe.get_meta(linked).issingle:
				continue
			count, names = _count_links(linked, context, doctype, name)
		except Exception:
			frappe.log_error(title=f"CRM where-used: {linked} not counted ({doctype} {name})")
			continue
		if count:
			rows.append(_place(linked, count, names, fields=list(context.get("fieldname") or [])))
	return sorted(rows, key=lambda row: row["label"])


def _count_links(linked: str, context: dict, doctype: str, name: str) -> tuple[int, list[str]]:
	# frappe.qb, not get_all: counting needs an aggregate, and its string syntax differs per Frappe version
	child = context.get("child_doctype")
	table = frappe.qb.DocType(child or linked)
	criterion = Criterion.any([table[fieldname] == name for fieldname in context.get("fieldname") or []])
	if context.get("doctype_fieldname"):
		criterion = criterion & (table[context["doctype_fieldname"]] == doctype)

	if child:
		criterion = criterion & (table.parenttype == linked)
		parents = frappe.qb.from_(table).select(table.parent).distinct().where(criterion).run()
		names = [row[0] for row in parents]
		return len(names), names[:NAMES_LIMIT]

	total = frappe.qb.from_(table).select(Count("*")).where(criterion).run()[0][0]
	if not total:
		return 0, []
	rows = frappe.qb.from_(table).select(table.name).where(criterion).limit(NAMES_LIMIT).run()
	return total, [row[0] for row in rows]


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
