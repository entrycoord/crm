import frappe
from frappe import _

from crm.api.contact import contact_label_support


def get_row_label(doctype, contact, value_field, value):
	if not value:
		return ""
	return frappe.db.get_value(doctype, {"parent": contact, value_field: value}, "label") or ""


def get_contact_rows(rows, value_field, with_label):
	"""A contact's emails or phones for the side panel dropdown, with their labels when those are on."""
	return [
		{"name": row.name, value_field: row.get(value_field)}
		| ({"label": row.get("label") or ""} if with_label else {})
		for row in rows
	]


@frappe.whitelist()
def get_deal_contacts(name: str):
	if not frappe.has_permission("CRM Deal", "read", name):
		frappe.throw(_("Not permitted"), frappe.PermissionError)

	contacts = frappe.get_all(
		"CRM Contacts",
		filters={"parenttype": "CRM Deal", "parent": name},
		fields=["contact", "is_primary"],
		order_by="is_primary desc, idx asc",
		distinct=True,
	)
	support = contact_label_support()
	deal_contacts = []
	for contact in contacts:
		if not contact.contact:
			continue

		is_primary = contact.is_primary
		can_write = frappe.has_permission("Contact", "write", contact.contact)
		contact = frappe.get_doc("Contact", contact.contact).as_dict()

		_contact = {
			"name": contact.name,
			"image": contact.image,
			"full_name": contact.full_name,
			"email": contact.email_id,
			"mobile_no": contact.mobile_no,
			"is_primary": is_primary,
			# Every email and phone, so the deal side panel can edit them in place
			"email_ids": get_contact_rows(contact.email_ids, "email_id", support["email"]),
			"phone_nos": get_contact_rows(contact.phone_nos, "phone", support["phone"]),
			"can_write": can_write,
		}
		if support["email"]:
			_contact["email_label"] = get_row_label(
				"Contact Email", contact.name, "email_id", contact.email_id
			)
		if support["phone"]:
			_contact["mobile_label"] = get_row_label(
				"Contact Phone", contact.name, "phone", contact.mobile_no
			)
		deal_contacts.append(_contact)
	return deal_contacts
