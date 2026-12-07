import frappe

from crm.utils import lead_copy


@frappe.whitelist()
def can_copy_lead():
	"""Whether the Copy action of the lead page is on for the user."""
	return lead_copy.can_copy()


@frappe.whitelist()
def get_lead_copy_options(lead: str):
	"""The fields the Copy dialog asks about, with the values of the lead to copy."""
	return lead_copy.get_copy_options(lead)


@frappe.whitelist()
def get_lead_copy_field_choices():
	"""The fields of the lead the setting can offer in the Copy dialog (for the settings page)."""
	return lead_copy.get_askable_fields()


@frappe.whitelist(methods=["POST"])
def copy_lead(lead: str, changes: str | dict | None = None):
	"""Copy a lead; returns the name of the copy."""
	return lead_copy.copy_lead(lead, changes)
