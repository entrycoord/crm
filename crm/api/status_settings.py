# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Server side of the Statuses page of the CRM Settings (Lead and Deal statuses).

Who may change what is decided by the **permissions of the status doctype** (create / write /
delete, i.e. its DocPerm or Custom DocPerm) and nothing else: no role name is built in. This API
never bypasses them, so a site that took a right away from a role (client data: Custom DocPerm) is
respected here, in the Desk and over REST alike. A user who may write the doctype is a "manager" of
the statuses; everybody with read access may read the list.

Deleting or renaming a status through the Desk or REST is not blocked by this module (that is
the DocPerm's job); what has to follow a rename, a merge or a delete is done in doc hooks
(`crm.utils.rename_follow`, `crm.utils.status_views`), so those paths are covered as well.

Merging ("Move records to...", Frappe's `rename_doc(merge=True)`) cannot be undone, so it follows
the common rule for such actions: the caller must confirm the number of references it was
shown, the merge is one transaction (any error leaves the old status untouched), a comment on the
target tells who did it and how much moved, and the hook `crm_status_merged` lets other apps
(e.g. platform_customize notifying chosen roles) react. A hook that fails is logged and announced,
it does not undo the merge.
"""

import frappe
from frappe import _
from frappe.query_builder.functions import Count, Max
from frappe.utils import cint

from crm.api.status_realtime import publish_statuses_updated
from crm.api.where_used import get_where_used
from crm.utils.status_views import reconcile_views, status_order, status_order_by

# Types a new record may start in: the first status of the list is what CRM gives to a new record
STARTING_TYPES_EXCLUDED = ("Won", "Lost")

# status doctype -> where the records using it live
STATUS_KINDS = {
	"CRM Lead Status": {
		"name_field": "lead_status",
		"record_doctype": "CRM Lead",
		"record_field": "status",
		"has_probability": False,
	},
	"CRM Deal Status": {
		"name_field": "deal_status",
		"record_doctype": "CRM Deal",
		"record_field": "status",
		"has_probability": True,
	},
}

NAME_MAX_LENGTH = 140


# --- guards ----------------------------------------------------------------------------------


def _kind(doctype: str) -> dict:
	kind = STATUS_KINDS.get(doctype)
	if not kind:
		frappe.throw(_("{0} statuses cannot be edited here.").format(_(doctype)), frappe.ValidationError)
	return kind


def is_manager(doctype: str) -> bool:
	"""A manager of the statuses is whoever may write the status doctype."""
	return bool(frappe.has_permission(doctype, "write"))


def _require_manager(doctype: str, *ptypes: str):
	"""The user must be a manager (write right, with a clear message) and hold every right needed."""
	_kind(doctype)
	if not is_manager(doctype):
		frappe.throw(_("Only managers can change statuses."), frappe.PermissionError)
	for ptype in ptypes:
		frappe.has_permission(doctype, ptype, throw=True)


def _field_options(doctype: str, fieldname: str) -> list[str]:
	options = frappe.get_meta(doctype).get_field(fieldname).options or ""
	return [option for option in options.split("\n") if option]


def _clean_name(value) -> str:
	name = " ".join(str(value or "").split())
	if not name:
		frappe.throw(_("The status needs a name."), frappe.ValidationError)
	if len(name) > NAME_MAX_LENGTH:
		frappe.throw(_("The status name is too long (at most {0} characters).").format(NAME_MAX_LENGTH))
	return name


def _must_exist(doctype: str, name: str):
	if not frappe.db.exists(doctype, name):
		frappe.throw(
			_("The status {0} no longer exists. The list was reloaded.").format(frappe.bold(name)),
			frappe.DoesNotExistError,
		)


def _types(doctype: str) -> dict[str, str]:
	return {row.name: row.type for row in frappe.get_all(doctype, fields=["name", "type"])}


def _check_starting_status(doctype: str, order: list[str], types: dict[str, str]):
	"""The first status is the one every new record starts in: not a closed state."""
	if order and types.get(order[0]) in STARTING_TYPES_EXCLUDED:
		frappe.throw(
			_(
				"The first status ({0}) is where every new record starts. It cannot be of type Won or Lost."
			).format(frappe.bold(order[0])),
			frappe.ValidationError,
		)


def _usage_counts(kind: dict) -> dict[str, int]:
	try:
		table = frappe.qb.DocType(kind["record_doctype"])
		field = table[kind["record_field"]]
		rows = frappe.qb.from_(table).select(field, Count("*")).groupby(field).run()
	except Exception:
		frappe.log_error(title=f"CRM status usage not counted ({kind['record_doctype']})")
		return {}
	return {name: count for name, count in rows if name}


# --- reading ---------------------------------------------------------------------------------


@frappe.whitelist()
def get_statuses(doctype: str) -> dict:
	"""The statuses in list order, what the page may offer, and what this user may do.

	`used` (how many records carry the status) is only given to managers: it counts every
	record, also the ones a Sales User cannot open."""
	kind = _kind(doctype)
	frappe.has_permission(doctype, "read", throw=True)
	manager = is_manager(doctype)

	fields = ["name", "color", "type", "position"]
	if kind["has_probability"]:
		fields.append("probability")
	rows = frappe.get_all(doctype, fields=fields, order_by=status_order_by(doctype))

	usage = _usage_counts(kind) if manager else {}
	statuses = [
		{
			"name": row.name,
			"color": row.color or "gray",
			"type": row.type or "Open",
			"position": row.position or 0,
			"probability": row.get("probability") or 0,
			"used": usage.get(row.name, 0) if manager else None,
		}
		for row in rows
	]

	return {
		"doctype": doctype,
		"record_doctype": kind["record_doctype"],
		"has_probability": kind["has_probability"],
		"statuses": statuses,
		"colors": _field_options(doctype, "color"),
		"types": _field_options(doctype, "type"),
		"can": {
			"create": manager and bool(frappe.has_permission(doctype, "create")),
			"write": manager and bool(frappe.has_permission(doctype, "write")),
			"delete": manager and bool(frappe.has_permission(doctype, "delete")),
		},
	}


# --- changing --------------------------------------------------------------------------------


@frappe.whitelist()
def create_status(doctype: str, name: str, color: str = "gray", type: str = "Open", probability=None) -> str:
	"""Append a status at the end of the list. It becomes a visible column of the saved kanban
	boards (doc hook)."""
	kind = _kind(doctype)
	_require_manager(doctype, "create")
	name = _clean_name(name)
	if frappe.db.exists(doctype, name):
		frappe.throw(
			_("A status named {0} already exists.").format(frappe.bold(name)), frappe.DuplicateEntryError
		)

	order = status_order(doctype)
	values = {
		"doctype": doctype,
		kind["name_field"]: name,
		"color": _choice(doctype, "color", color),
		"type": _choice(doctype, "type", type),
		"position": _max_position(doctype) + 1,
	}
	if kind["has_probability"] and probability not in (None, ""):
		values["probability"] = _probability(probability)
	if not order:
		_check_starting_status(doctype, [name], {name: values["type"]})

	return frappe.get_doc(values).insert().name


def _max_position(doctype: str) -> int:
	table = frappe.qb.DocType(doctype)
	rows = frappe.qb.from_(table).select(Max(table.position)).run()
	return cint(rows[0][0]) if rows else 0


def _choice(doctype: str, fieldname: str, value) -> str:
	options = _field_options(doctype, fieldname)
	if value not in options:
		frappe.throw(
			_("{0} is not an allowed value.").format(frappe.bold(str(value))), frappe.ValidationError
		)
	return value


def _probability(value) -> int:
	number = cint(value)
	if not 0 <= number <= 100:
		frappe.throw(_("The probability is a percentage between 0 and 100."), frappe.ValidationError)
	return number


@frappe.whitelist()
def update_status(doctype: str, name: str, color=None, type=None, probability=None) -> dict:
	"""Change colour, type or probability of one status (what is not given stays)."""
	kind = _kind(doctype)
	_require_manager(doctype, "write")
	_must_exist(doctype, name)

	doc = frappe.get_doc(doctype, name)
	if color is not None:
		doc.color = _choice(doctype, "color", color)
	if type is not None:
		doc.type = _choice(doctype, "type", type)
		types = _types(doctype)
		types[name] = doc.type
		_check_starting_status(doctype, status_order(doctype), types)
	if probability is not None:
		if not kind["has_probability"]:
			frappe.throw(_("A {0} has no probability.").format(_(doctype)), frappe.ValidationError)
		doc.probability = _probability(probability)
	doc.save()
	return {"name": doc.name}


@frappe.whitelist()
def reorder_statuses(doctype: str, names) -> dict:
	"""Set the order of the list: `names` is every status, first to last. The Position column
	becomes 1..n, and the saved kanban boards that were never arranged by hand follow."""
	_kind(doctype)
	_require_manager(doctype, "write")
	names = frappe.parse_json(names)
	current = status_order(doctype)
	if not isinstance(names, list) or sorted(names) != sorted(current) or len(set(names)) != len(names):
		frappe.throw(
			_("The status list was changed in the meantime. It was reloaded; please try again."),
			frappe.ValidationError,
		)
	_check_starting_status(doctype, names, _types(doctype))

	positions = {row.name: row.position for row in frappe.get_all(doctype, fields=["name", "position"])}
	changed = [name for index, name in enumerate(names, 1) if positions.get(name) != index]
	if not changed and names == current:
		return {"changed": 0, "views": []}

	for index, name in enumerate(names, 1):
		if positions.get(name) != index:
			# no save(): one reorder must not fire a hook (and a board update) per row
			frappe.db.set_value(doctype, name, "position", index, update_modified=False)
	views = reconcile_views(doctype, previous_order=current, add=set(), drop=set())
	publish_statuses_updated(frappe._dict(doctype=doctype))
	return {"changed": len(changed), "views": views["updated"], "skipped_views": views["skipped"]}


@frappe.whitelist()
def rename_status(doctype: str, name: str, new_name: str) -> str:
	"""Rename a status. Records, saved views, translations and (through other apps' hooks)
	their own references follow; the rename itself is Frappe's `rename_doc`."""
	_kind(doctype)
	_require_manager(doctype, "write")
	_must_exist(doctype, name)
	new_name = _clean_name(new_name)
	if new_name == name:
		return name
	if new_name.lower() != name.lower() and frappe.db.exists(doctype, new_name):
		frappe.throw(
			_(
				"A status named {0} already exists. To join the two, use Move to... on the status you want to remove."
			).format(frappe.bold(new_name)),
			frappe.DuplicateEntryError,
		)
	return frappe.rename_doc(doctype, name, new_name, merge=False, show_alert=False)


# --- merge and delete ------------------------------------------------------------------------


def _reference_total(usage: dict) -> int:
	"""Everything the confirmation number stands for: the records that carry the status (also
	child rows and other apps' settings) and what other apps keep in plain fields."""
	return sum(row["count"] for row in usage["records"]) + sum(row["count"] for row in usage["extensions"])


@frappe.whitelist()
def get_merge_preview(doctype: str, name: str, target: str | None = None) -> dict:
	"""What a merge (or a delete) of `name` would touch, for the confirmation dialog."""
	_kind(doctype)
	_require_manager(doctype, "write")
	_must_exist(doctype, name)

	usage = get_where_used(doctype, name)
	types = _types(doctype)
	preview = {
		**usage,
		"total": _reference_total(usage),
		"type": types.get(name),
		"target": None,
		"is_last": len(types) <= 1,
	}
	if target and frappe.db.exists(doctype, target):
		preview["target"] = {"name": target, "type": types.get(target)}
	return preview


@frappe.whitelist()
def merge_status(doctype: str, name: str, target: str, expected_count) -> dict:
	"""Join `name` into `target` (every reference moves, `name` is deleted), after the caller
	confirmed the number of references it was shown."""
	_kind(doctype)
	_require_manager(doctype, "write", "delete")
	_must_exist(doctype, name)
	_must_exist(doctype, target)
	if name == target:
		frappe.throw(_("Choose another status to move the records to."), frappe.ValidationError)

	order = [status for status in status_order(doctype) if status != name]
	_check_starting_status(doctype, order, _types(doctype))

	usage = get_where_used(doctype, name)
	total = _reference_total(usage)
	if cint(expected_count) != total:
		frappe.throw(
			_(
				"The number of references changed from {0} to {1} while the dialog was open. Nothing was moved; please review and confirm again."
			).format(cint(expected_count), total),
			frappe.ValidationError,
		)

	summary = {
		"doctype": doctype,
		"old": name,
		"target": target,
		"records": total,
		"views": [view["name"] for view in usage["views"]],
		"user": frappe.session.user,
	}
	# one transaction: an error anywhere rolls the whole merge back and `name` stays untouched
	frappe.rename_doc(doctype, name, target, merge=True, show_alert=False)

	_log_merge(summary)
	summary["hook_failures"] = _run_merge_hooks(summary)
	return summary


def _log_merge(summary: dict):
	try:
		frappe.get_doc(summary["doctype"], summary["target"]).add_comment(
			"Info",
			_("{0} moved {1} reference(s) from the status {2} into this one and deleted {2}.").format(
				frappe.bold(summary["user"]), summary["records"], frappe.bold(summary["old"])
			),
		)
	except Exception:
		frappe.log_error(
			title=f"CRM status merge: comment not written ({summary['old']} -> {summary['target']})"
		)


def _run_merge_hooks(summary: dict) -> list[str]:
	"""`crm_status_merged`: `callable(doctype, old, target, summary)` of other apps (e.g. to notify
	chosen roles). The merge is done and stays done; a hook that fails is logged and announced."""
	failed = []
	for path in frappe.get_hooks("crm_status_merged") or []:
		try:
			frappe.get_attr(path)(
				doctype=summary["doctype"],
				old=summary["old"],
				target=summary["target"],
				summary=dict(summary),
			)
		except Exception:
			failed.append(path)
			frappe.log_error(title=f"CRM status merge hook failed: {path}")
	if failed:
		frappe.msgprint(
			_("The statuses were joined, but these follow-up actions failed: {0}. See the Error Log.").format(
				", ".join(failed)
			),
			indicator="orange",
			alert=True,
		)
	return failed


@frappe.whitelist()
def delete_status(doctype: str, name: str) -> str:
	"""Delete a status that nothing uses. A used status is never deleted: its records have to be
	moved to another one (`merge_status`)."""
	_kind(doctype)
	_require_manager(doctype, "delete")
	_must_exist(doctype, name)

	order = status_order(doctype)
	if len(order) <= 1:
		frappe.throw(_("The last status cannot be deleted."), frappe.ValidationError)
	_check_starting_status(doctype, [status for status in order if status != name], _types(doctype))

	usage = get_where_used(doctype, name)
	if usage["records"] or usage["extensions"]:
		frappe.throw(
			_(
				"The status {0} is in use ({1} reference(s)). Use Move to... to move them to another status first."
			).format(frappe.bold(name), _reference_total(usage)),
			frappe.LinkExistsError,
		)
	frappe.delete_doc(doctype, name)
	return name


@frappe.whitelist()
def reconcile_kanban_views(doctype: str) -> dict:
	"""Bring the saved kanban boards in line with the status list (repair for a board that
	missed a change, e.g. after a status was removed with SQL)."""
	_kind(doctype)
	_require_manager(doctype, "write")
	result = reconcile_views(doctype)
	return {"updated": len(result["updated"]), "skipped": result["skipped"]}
