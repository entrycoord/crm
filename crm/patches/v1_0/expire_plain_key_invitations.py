import re

import frappe


def execute():
	"""Invitation keys are stored hashed now.

	A key still in plain text was readable by every Sales User, and a Sales Manager could create or
	rewrite any invitation, so none of these is kept: the open ones expire and can be sent again."""
	for invitation in frappe.get_all(
		"CRM Invitation", filters={"key": ["is", "set"]}, fields=["name", "key", "status"]
	):
		if re.fullmatch(r"[0-9a-f]{64}", invitation.key):
			continue
		values = {"key": None}
		if invitation.status == "Pending":
			values["status"] = "Expired"
		frappe.db.set_value("CRM Invitation", invitation.name, values)
