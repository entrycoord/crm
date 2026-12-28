"""Copying a CRM Lead (the "Allow Copying a Lead" setting of FCRM Settings).

A copy is a new Lead with the data of the source and nothing of its history:

- it starts with the status a new lead gets, its own SLA and no status log, responses, lost reason or
  conversion; the fields of the Lead that are `no_copy` stay empty; the product rows are copied;
- `copied_from` links it to the lead it came from and `flags.in_copy` is set while it is inserted, so the
  Lead's own hooks do not repeat work the source already did (website enrichment) and other apps can keep
  customer-facing automation away from the copy (a flow can test `copied_from`, the field is set at insert);
- the fields listed in the setting (`lead_copy_fields`) are asked in the Copy dialog and may differ from the
  source (for example the product variant); no other field can be changed through the API;
- all or nothing: a copy that fails leaves no lead behind.

A field of the setting that no longer exists (a removed Custom Field) is skipped and reported, never an error.
"""

import frappe
from frappe import _

LEAD = "CRM Lead"

# Reset on the copy: its own status and SLA, no history, not converted, no external sync identity
RESET_VALUES = {
	"status": None,
	"converted": 0,
	"lead_score": 0,
	"lost_reason": None,
	"lost_notes": None,
	"sla": None,
	"sla_creation": None,
	"sla_status": None,
	"response_by": None,
	"first_response_time": None,
	"first_responded_on": None,
	"last_response_time": None,
	"last_responded_on": None,
	"communication_status": None,
	"last_inbound_at": None,
	"last_outbound_at": None,
	"awaiting_reply_since": None,
	"facebook_lead_id": None,
	"facebook_form_id": None,
}
RESET_TABLES = ("status_change_log", "rolling_responses")

# Never offered in the dialog: set by the copy itself or computed from other fields
NOT_ASKED = set(RESET_VALUES) | {
	"name",
	"naming_series",
	"copied_from",
	"lead_name",
	"total",
	"net_total",
	"image",
	"organization_logo",
}
ASKABLE_FIELDTYPES = (
	"Data",
	"Select",
	"Link",
	"Check",
	"Int",
	"Float",
	"Currency",
	"Percent",
	"Date",
	"Datetime",
	"Small Text",
	"Text",
)


def copy_enabled() -> bool:
	return bool(frappe.db.get_single_value("FCRM Settings", "enable_lead_copy"))


def can_copy(lead: str | None = None) -> bool:
	"""The Copy action is on and the user may create leads (and read the one to copy)."""
	if not copy_enabled() or not frappe.has_permission(LEAD, "create"):
		return False
	return not lead or bool(frappe.has_permission(LEAD, "read", lead))


def is_askable(df) -> bool:
	return bool(
		df.fieldtype in ASKABLE_FIELDTYPES
		and df.fieldname not in NOT_ASKED
		and not df.hidden
		and not df.read_only
	)


def get_askable_fields() -> list[dict]:
	"""The fields of the Lead the setting can offer in the Copy dialog (label translated)."""
	fields = []
	for df in frappe.get_meta(LEAD).fields:
		if is_askable(df):
			fields.append(
				{
					"fieldname": df.fieldname,
					"label": _(df.label or df.fieldname),
					"fieldtype": df.fieldtype,
				}
			)
	return fields


def configured_fieldnames() -> list[str]:
	settings = frappe.get_single("FCRM Settings")
	names = []
	for row in settings.get("lead_copy_fields") or []:
		if row.field_name and row.field_name not in names:
			names.append(row.field_name)
	return names


def split_configured_fields() -> tuple[list, list[str]]:
	"""(the configured fields that exist and may be asked, the names that no longer can be)."""
	meta = frappe.get_meta(LEAD)
	usable, skipped = [], []
	for name in configured_fieldnames():
		df = meta.get_field(name)
		if df and is_askable(df):
			usable.append(df)
		else:
			skipped.append(name)
	return usable, skipped


def get_copy_options(lead: str) -> dict:
	"""What the Copy dialog shows: the fields to ask, each with the value of the source lead."""
	if not can_copy(lead):
		return {"enabled": False, "fields": [], "skipped": []}
	source = frappe.get_doc(LEAD, lead)
	usable, skipped = split_configured_fields()
	fields = []
	for df in usable:
		fields.append(
			{
				"fieldname": df.fieldname,
				"label": _(df.label or df.fieldname),
				"fieldtype": df.fieldtype,
				"options": df.options,
				"reqd": df.reqd,
				"default": source.get(df.fieldname),
			}
		)
	return {"enabled": True, "fields": fields, "skipped": skipped}


def validate_configured_fields(rows, previous_rows=None) -> None:
	"""FCRM Settings `validate`: every row names a field the dialog can ask, each once.

	Only a row that is new or points to another field than before can be refused. A row that was valid when
	it was saved and whose field has since been removed, hidden or made read-only (a Custom Field or Property
	Setter changed) is kept and reported, so the other settings pages of FCRM Settings stay saveable.
	"""
	meta = frappe.get_meta(LEAD)
	known = {row.field_name for row in previous_rows or []}
	seen = set()
	stale = []
	for row in rows or []:
		df = meta.get_field(row.field_name)
		if not df or not is_askable(df):
			if row.field_name in known:
				stale.append(row.field_name)
			else:
				frappe.throw(
					_("Row {0}: {1} is not a field of the lead that can be asked when copying").format(
						row.idx, row.field_name
					)
				)
		if row.field_name in seen:
			frappe.throw(_("Row {0}: {1} is listed twice").format(row.idx, row.field_name))
		seen.add(row.field_name)
	if stale:
		message = _(
			"These fields of the lead copy settings can no longer be asked and are skipped: {0}"
		).format(", ".join(stale))
		frappe.log_error(title="Lead copy: skipped fields", message=message)
		frappe.msgprint(message, indicator="orange", alert=True)


def copy_lead(lead: str, changes: dict | None = None) -> str:
	"""Create the copy of a lead and return its name (all or nothing)."""
	if not copy_enabled():
		frappe.throw(_("Copying a lead is not switched on"), frappe.ValidationError)
	frappe.has_permission(LEAD, "create", throw=True)
	frappe.has_permission(LEAD, "read", lead, throw=True)
	changes = _parse_changes(changes)
	usable, _skipped = split_configured_fields()
	allowed = {df.fieldname for df in usable}
	for fieldname in changes:
		if fieldname not in allowed:
			frappe.throw(_("{0} cannot be changed while copying").format(fieldname), frappe.ValidationError)

	source = frappe.get_doc(LEAD, lead)
	# a field the user may not read (permission level) is not copied into a lead they will be able to read
	source.apply_fieldlevel_read_permissions()
	new = frappe.copy_doc(source, ignore_no_copy=False)
	for fieldname, value in RESET_VALUES.items():
		if new.meta.has_field(fieldname):
			new.set(fieldname, value)
	for table in RESET_TABLES:
		new.set(table, [])
	# per-user marks of the source (likes, seen-by) are not the copy's; assignments and comments are not copied
	for fieldname in ("_liked_by", "_seen"):
		new.set(fieldname, None)
	for fieldname, value in changes.items():
		new.set(fieldname, value)
	new.copied_from = source.name
	new.flags.in_copy = True

	savepoint = "crm_copy_lead"
	frappe.db.savepoint(savepoint)
	try:
		new.insert()
	except Exception:
		frappe.db.rollback(save_point=savepoint)
		raise
	return new.name


def _parse_changes(changes) -> dict:
	if isinstance(changes, str):
		changes = frappe.parse_json(changes)
	if not changes:
		return {}
	if not isinstance(changes, dict):
		frappe.throw(_("The changes of a copy must be a set of field values"), frappe.ValidationError)
	return changes
