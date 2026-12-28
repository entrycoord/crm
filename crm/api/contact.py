import frappe
from frappe import _

from crm.api.whatsapp_number_change import NumberChange

LABEL_MAX_LENGTH = 140
# FCRM Settings "show_contact_labels" labels the rows of these child tables with a "label" field
LABEL_DOCTYPES = {"email": "Contact Email", "phone": "Contact Phone"}


def contact_label_support() -> dict[str, bool]:
	"""Which contact rows can carry a label: the setting is on and the `label` field exists.

	A removed switch, an unreadable setting or a missing Custom Field turns the labels off
	instead of breaking the contact screens.
	"""
	off = {"email": False, "phone": False}
	try:
		if not frappe.get_meta("FCRM Settings").has_field("show_contact_labels"):
			return off
		enabled = frappe.db.get_single_value("FCRM Settings", "show_contact_labels")
		# None: the default (on) is not stored yet
		if enabled is not None and not int(enabled):
			return off
		return {
			kind: bool(frappe.get_meta(doctype).has_field("label"))
			for kind, doctype in LABEL_DOCTYPES.items()
		}
	except Exception:
		frappe.log_error(title="CRM: could not read the contact label support")
		return off


@frappe.whitelist()
def get_label_support():
	from crm.api.session import get_session_role_flags

	get_session_role_flags()
	return contact_label_support()


def validate(doc, method):
	update_deals_email_mobile_no(doc)


def update_deals_email_mobile_no(doc):
	linked_deals = frappe.get_all(
		"CRM Contacts",
		filters={"contact": doc.name, "is_primary": 1},
		fields=["parent"],
	)

	for linked_deal in linked_deals:
		deal = frappe.db.get_values("CRM Deal", linked_deal.parent, ["email", "mobile_no"], as_dict=True)[0]
		changed = [
			[fieldname, deal[fieldname], value]
			for fieldname, value in (("email", doc.email_id), ("mobile_no", doc.mobile_no))
			if (deal[fieldname] or "") != (value or "")
		]
		if not changed:
			continue

		number_change = NumberChange.agreed("CRM Deal", linked_deal.parent, deal.mobile_no, doc.mobile_no)
		frappe.db.set_value(
			"CRM Deal", linked_deal.parent, {fieldname: new for fieldname, _old, new in changed}
		)
		if number_change:
			number_change.apply()
		add_deal_version(linked_deal.parent, changed)


def add_deal_version(deal: str, changed: list) -> None:
	"""Write the timeline entry that `frappe.db.set_value` skips but a save would have made."""
	frappe.get_doc(
		{
			"doctype": "Version",
			"ref_doctype": "CRM Deal",
			"docname": deal,
			"data": frappe.as_json({"changed": changed}),
		}
	).insert(ignore_permissions=True)


@frappe.whitelist()
def get_linked_deals(contact: str):
	"""The deals that list the contact and that the user can read, the last changed first."""

	if not frappe.has_permission("Contact", "read", contact):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	return frappe.get_list(
		"CRM Deal",
		filters=[["CRM Contacts", "contact", "=", contact]],
		fields=[
			"name",
			"organization",
			"organization.organization_logo as organization_logo",
			"currency",
			"deal_value",
			"status",
			"email",
			"mobile_no",
			"deal_owner",
			"deal_owner.full_name as deal_owner_name",
			"modified",
		],
		order_by="modified desc",
		distinct=True,
	)


@frappe.whitelist()
def create_new(contact: str, field: str, value: str, label: str | None = None):
	"""Create new email or phone for a contact, with a label when the labels are on"""
	if not frappe.has_permission("Contact", "write", contact):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	contact = frappe.get_cached_doc("Contact", contact)
	label = clean_label(label)
	support = contact_label_support()

	if field == "email":
		email = {"email_id": value, "is_primary": 1 if len(contact.email_ids) == 0 else 0}
		if label and support["email"]:
			email["label"] = label
		contact.append("email_ids", email)
	elif field in ("mobile_no", "phone"):
		mobile_no = {"phone": value, "is_primary_mobile_no": 1 if len(contact.phone_nos) == 0 else 0}
		if label and support["phone"]:
			mobile_no["label"] = label
		contact.append("phone_nos", mobile_no)
	else:
		frappe.throw(_("Invalid field"))

	contact.save()
	return True


def clean_label(label: str | None) -> str:
	label = (label or "").strip()
	if len(label) > LABEL_MAX_LENGTH:
		frappe.throw(_("A label can be at most {0} characters long").format(LABEL_MAX_LENGTH))
	return label


@frappe.whitelist()
def set_label(contact: str, field: str, value: str, label: str = ""):
	"""Set the label of the email address or phone number `value` of a contact"""
	if not frappe.has_permission("Contact", "write", contact):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	kind = {"email": "email", "mobile_no": "phone", "phone": "phone"}.get(field)
	if not kind:
		frappe.throw(_("Invalid field"))
	if not contact_label_support()[kind]:
		frappe.throw(_("Labels are not enabled for {0}").format(_(LABEL_DOCTYPES[kind])))

	label = clean_label(label)
	contact = frappe.get_doc("Contact", contact)
	rows, value_field = (contact.email_ids, "email_id") if kind == "email" else (contact.phone_nos, "phone")
	row = next((r for r in rows if r.get(value_field) == value), None)
	if not row:
		frappe.throw(_("{0} was not found on this contact").format(value))

	row.label = label
	contact.save()
	return True


@frappe.whitelist()
def set_as_primary(contact: str, field: str, value: str):
	"""Set email or phone as primary for a contact"""
	if not frappe.has_permission("Contact", "write", contact):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	contact = frappe.get_doc("Contact", contact)

	if field == "email":
		for email in contact.email_ids:
			if email.email_id == value:
				email.is_primary = 1
			else:
				email.is_primary = 0
	elif field in ("mobile_no", "phone"):
		name = "is_primary_mobile_no" if field == "mobile_no" else "is_primary_phone"
		for phone in contact.phone_nos:
			if phone.phone == value:
				phone.set(name, 1)
			else:
				phone.set(name, 0)
	else:
		frappe.throw(_("Invalid field"))

	contact.save()
	return True


@frappe.whitelist()
def search_emails(txt: str):
	"""Contacts to suggest as email recipients: [full_name, email, contact, label] rows.

	With contact labels on, every email address of a matching contact is offered, not only
	the primary one, and the label of the address is the last element.
	"""
	doctype = "Contact"
	meta = frappe.get_meta(doctype)
	filters = [["Contact", "email_id", "is", "set"]]

	if meta.get("fields", {"fieldname": "enabled", "fieldtype": "Check"}):
		filters.append([doctype, "enabled", "=", 1])
	if meta.get("fields", {"fieldname": "disabled", "fieldtype": "Check"}):
		filters.append([doctype, "disabled", "!=", 1])

	or_filters = []
	search_fields = ["full_name", "email_id", "name"]
	if txt:
		for f in search_fields:
			or_filters.append([doctype, f.strip(), "like", f"%{txt}%"])

	def find_contacts(extra_filters=None):
		return frappe.get_list(
			doctype,
			filters=filters + (extra_filters or []),
			fields=search_fields,
			or_filters=or_filters if not extra_filters else None,
			limit_start=0,
			limit_page_length=20,
			order_by="email_id, full_name, name",
			ignore_permissions=False,
			as_list=True,
			strict=False,
		)

	results = find_contacts()
	if not contact_label_support()["email"]:
		return results

	return with_email_labels(results, txt, find_contacts)


def with_email_labels(contacts, txt, find_contacts):
	"""Expand the contacts to one row per email address, each with its label"""
	if txt:
		# contacts that match through a secondary address only; find_contacts applies the permissions
		matching = frappe.get_all(
			"Contact Email",
			filters={"parenttype": "Contact", "email_id": ["like", f"%{txt}%"]},
			pluck="parent",
			limit_page_length=20,
		)
		if matching:
			known = {c[2] for c in contacts}
			contacts = [
				*contacts,
				*[c for c in find_contacts([["Contact", "name", "in", matching]]) if c[2] not in known],
			]

	rows_by_contact = {}
	if contacts:
		for row in frappe.get_all(
			"Contact Email",
			filters={"parenttype": "Contact", "parent": ["in", [c[2] for c in contacts]]},
			fields=["parent", "email_id", "label", "is_primary"],
			order_by="parent, is_primary desc, idx",
		):
			rows_by_contact.setdefault(row.parent, []).append(row)

	out, seen = [], set()
	for full_name, primary_email, name in contacts:
		rows = rows_by_contact.get(name) or [frappe._dict(email_id=primary_email, label="")]
		for row in rows:
			if not row.email_id or row.email_id.lower() in seen:
				continue
			seen.add(row.email_id.lower())
			out.append([full_name, row.email_id, name, row.label or ""])
	return out
