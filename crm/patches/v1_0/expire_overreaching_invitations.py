import frappe

ROLES_ONLY_AN_ADMIN_INVITES = ("System Manager", "Sales Manager")


def execute():
	"""Expire open invitations that could give more than their inviter could.

	Until now a Sales Manager could create or rewrite any invitation, a System Manager one too."""
	for invitation in frappe.get_all(
		"CRM Invitation",
		filters={"status": "Pending"},
		fields=["name", "role", "owner", "invited_by", "modified_by"],
	):
		people = {invitation.owner, invitation.invited_by, invitation.modified_by}
		if all(could_invite(user, invitation.role) for user in people):
			continue
		frappe.db.set_value("CRM Invitation", invitation.name, {"status": "Expired", "key": None})


def could_invite(user: str | None, role: str) -> bool:
	if not user:
		return False
	roles = set(frappe.get_roles(user))
	if "System Manager" in roles:
		return True
	return "Sales Manager" in roles and role not in ROLES_ONLY_AN_ADMIN_INVITES
