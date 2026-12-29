import re

import frappe

STANDARD_SCRIPTS = ("Create Quotation from CRM Deal", "Create Quotation from CRM Lead")
# only the translated toasts: the rest of a script names doctypes and methods
TOAST = re.compile(r'__\("Error while [^"]*"\)')


def execute():
	"""The stored standard quotation scripts say "ERP" in their error messages, like the current ones."""
	for name in STANDARD_SCRIPTS:
		stored = frappe.db.get_value("CRM Form Script", name, ["is_standard", "script"], as_dict=True)
		if not stored or not stored.is_standard:
			continue
		script = TOAST.sub(lambda toast: toast[0].replace("ERPNext", "ERP"), stored.script or "")
		if script != stored.script:
			frappe.db.set_value("CRM Form Script", name, "script", script)
