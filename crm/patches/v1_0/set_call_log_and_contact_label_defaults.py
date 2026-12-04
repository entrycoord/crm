import frappe

DEFAULTS = {"prefill_call_log": 1, "show_contact_labels": 1}


def execute():
	# A field added to a Single doctype has no stored value, and the first save of the settings
	# (e.g. by an after_migrate hook) would store 0 for it. Store the defaults while nothing is saved.
	for fieldname, default in DEFAULTS.items():
		stored = frappe.db.sql(
			"select 1 from `tabSingles` where doctype = 'FCRM Settings' and field = %s", fieldname
		)
		if not stored:
			frappe.db.set_single_value("FCRM Settings", fieldname, default)
