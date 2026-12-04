import frappe
from frappe import _

from crm.api.contact import contact_label_support


def get_row_label(doctype, contact, value_field, value):
	if not value:
		return ""
	return frappe.db.get_value(doctype, {"parent": contact, value_field: value}, "label") or ""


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
		contact = frappe.get_doc("Contact", contact.contact).as_dict()

		_contact = {
			"name": contact.name,
			"image": contact.image,
			"full_name": contact.full_name,
			"email": contact.email_id,
			"mobile_no": contact.mobile_no,
			"is_primary": is_primary,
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
