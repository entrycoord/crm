import frappe

# FCRM Settings "converted_leads_in_list": do the lead list and kanban show leads that were
# converted into a deal? "Hide" (the default, and the standard CRM behaviour) or "Show".


def converted_leads_shown() -> bool:
	"""True only when the setting says "Show". A removed field, an empty value or an unreadable setting means Hide."""
	try:
		if not frappe.get_meta("FCRM Settings").has_field("converted_leads_in_list"):
			return False
		return frappe.db.get_single_value("FCRM Settings", "converted_leads_in_list") == "Show"
	except Exception:
		frappe.log_error(title="CRM: could not read FCRM Settings.converted_leads_in_list")
		return False
