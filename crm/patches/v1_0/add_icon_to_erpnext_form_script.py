import re

import frappe

from crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings import get_crm_form_script

SCRIPT_NAME = "Create Quotation from CRM Deal"
QUOTATION_BUTTON = re.compile(r'label: __\("Create Quotation"\),(\s*icon:)?')


def execute():
	refresh_erpnext_form_script()


def refresh_erpnext_form_script():
	"""Give the stored standard form script the current version (button icons, translated toasts).

	Only a standard script that still has the icon-less quotation button is replaced; a script the site
	already refreshed or customised (an `icon:` right after the label) is left alone. Never raises.
	"""
	try:
		stored = frappe.db.get_value("CRM Form Script", SCRIPT_NAME, ["is_standard", "script"], as_dict=True)
		button = QUOTATION_BUTTON.search((stored.script if stored else "") or "")
		if not stored or not stored.is_standard or not button or button.group(1):
			return False
		frappe.db.set_value("CRM Form Script", SCRIPT_NAME, "script", get_crm_form_script())
		return True
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Error while refreshing the ERPNext form script")
		return False
