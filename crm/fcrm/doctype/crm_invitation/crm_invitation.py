# Copyright (c) 2024, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.model.document import Document

from crm.api.user import add_flow_role_on_joining, validate_no_role_profile
from crm.utils.site_url import get_site_url

INVITATION_DAYS = 3


class CRMInvitation(Document):
	# begin: auto-generated types
	# This code is auto-generated. Do not modify anything in this block.

	from typing import TYPE_CHECKING

	if TYPE_CHECKING:
		from frappe.types import DF

		accepted_at: DF.Datetime | None
		email: DF.Data
		email_sent_at: DF.Datetime | None
		invited_by: DF.Link | None
		key: DF.Data | None
		role: DF.Literal["", "Sales User", "Sales Manager", "System Manager"]
		status: DF.Literal["", "Pending", "Accepted", "Expired"]
	# end: auto-generated types

	def before_insert(self):
		frappe.utils.validate_email_address(self.email, True)
		self.validate_existing_user()

		self.status = "Pending"

	def validate(self):
		if self.is_new():
			validate_can_invite(self.role)
			# not in before_insert, permlevel fields are reset right after it for users without access
			self.invited_by = frappe.session.user
			# only the hash is stored, the key itself goes into the mail and nowhere else
			self.flags.key = frappe.generate_hash(length=32)
			self.key = frappe.utils.sha256_hash(self.flags.key)
		elif not self.flags.ignore_permissions and "System Manager" not in frappe.get_roles():
			frappe.throw(
				_("An invitation cannot be changed. Delete it and invite again."), frappe.PermissionError
			)

	def after_insert(self):
		self.invite_via_email()

	def invite_via_email(self):
		invite_link = get_site_url(f"/api/method/crm.api.accept_invitation?key={self.flags.key}")

		title = frappe.db.get_single_value("FCRM Settings", "brand_name") or "CRM"
		template = "crm_invitation"

		# Existing users have a preference; new invitees use the site language.
		language = frappe.get_cached_value("User", self.email, "language") or frappe.get_system_settings(
			"language"
		) or "en"
		previous_language = frappe.local.lang
		try:
			frappe.local.lang = language
			invitation_message = _("You have been invited to join {0}", lang=language).format(title)
			frappe.sendmail(
				recipients=self.email,
				subject=invitation_message,
				template=template,
				args={
					"title": title,
					"invite_link": invite_link,
					"invitation_message": invitation_message,
					"invitation_button": _("Accept Invitation", lang=language),
				},
				now=True,
			)
		finally:
			frappe.local.lang = previous_language
		self.db_set("email_sent_at", frappe.utils.now())

	@frappe.whitelist()
	def accept_invitation(self):
		frappe.only_for(["System Manager", "Sales Manager"], True)
		# the client may send the document with its own values
		self.reload()
		validate_can_invite(self.role)
		if frappe.db.exists("User", self.email):
			frappe.only_for("System Manager")
		if self.accept():
			# the invitee was not around to set a password, mail them a link to do it
			frappe.get_doc("User", self.email).send_welcome_mail_to_user()

	def accept(self):
		self.reload()
		if self.status != "Pending" or self.creation_is_too_old():
			frappe.throw(_("Invalid or expired key"))
		# the inviter's rights count as they are now, not as they were when he invited
		if not (
			frappe.db.get_value("User", self.invited_by, "enabled") and may_invite(self.role, self.invited_by)
		):
			frappe.throw(_("Invalid or expired key"))

		user, is_new_user = self.create_user_if_not_exists()
		if not is_new_user:
			validate_no_role_profile(user)
		if is_new_user or self.has_system_manager_behind_it():
			self.grant_role(user)
		elif set(ROLES_GRANTED[self.role]) - {row.role for row in user.roles}:
			frappe.throw(
				_("Only a System Manager can give an existing user a new role"), frappe.PermissionError
			)

		self.status = "Accepted"
		self.accepted_at = frappe.utils.now()
		self.key = None
		self.save(ignore_permissions=True)

		return is_new_user

	def creation_is_too_old(self) -> bool:
		# the daily job may not have expired it yet
		return frappe.utils.get_datetime(self.creation) < frappe.utils.get_datetime(expiry_limit())

	def has_system_manager_behind_it(self) -> bool:
		"""Whether the inviter is a System Manager, or one accepts it for the invitee.

		The invitee's own roles do not count: a Sales Manager's invitation would then block the
		modules of an invited System Manager."""
		people = {self.invited_by, frappe.session.user} - {self.email}
		return any("System Manager" in frappe.get_roles(user) for user in people)

	def grant_role(self, user):
		add_flow_role_on_joining(user)
		user.append_roles(*ROLES_GRANTED[self.role])
		if self.role == "Sales User":
			self.update_module_in_user(user, "FCRM")
		user.save(ignore_permissions=True)

	def update_module_in_user(self, user, module):
		block_modules = frappe.get_all(
			"Module Def",
			fields=["name as module"],
			filters={"name": ["!=", module]},
		)

		if block_modules:
			user.set("block_modules", block_modules)

	def validate_existing_user(self):
		# the invite would be accepted but the role never applied, so fail early
		if frappe.db.exists("User", self.email):
			validate_no_role_profile(frappe.get_doc("User", self.email))

	def create_user_if_not_exists(self):
		if not frappe.db.exists("User", self.email):
			first_name = self.email.split("@")[0].title()
			user = frappe.get_doc(
				doctype="User",
				user_type="System User",
				email=self.email,
				send_welcome_email=0,
				first_name=first_name,
				default_app="crm",
			).insert(ignore_permissions=True)
			return user, True

		return frappe.get_doc("User", self.email), False


# the roles a user gets with an invitation of the given role
ROLES_GRANTED = {
	"System Manager": ("System Manager", "Sales Manager", "Sales User"),
	"Sales Manager": ("Sales Manager", "Sales User"),
	"Sales User": ("Sales User",),
}


def may_invite(role: str, user: str | None = None) -> bool:
	"""Whether the user (default: the session user) may invite somebody with this role."""
	roles = frappe.get_roles(user)
	return "System Manager" in roles or (role == "Sales User" and "Sales Manager" in roles)


def validate_can_invite(role: str):
	if role not in ROLES_GRANTED:
		frappe.throw(_("Cannot invite for this role"), frappe.PermissionError)

	if not may_invite(role):
		frappe.throw(_("You are not allowed to invite {0}").format(_(role)), frappe.PermissionError)


def expiry_limit() -> str:
	"""Invitations made before this moment are expired."""
	return frappe.utils.add_days(frappe.utils.now(), -INVITATION_DAYS)


def expire_invitations(emails: list[str] | None = None):
	"""expire invitations after INVITATION_DAYS days"""
	filters = {"status": "Pending", "creation": ["<", expiry_limit()]}
	if emails:
		filters["email"] = ["in", emails]
	invitations_to_expire = frappe.db.get_all("CRM Invitation", filters=filters)
	for invitation in invitations_to_expire:
		invitation = frappe.get_doc("CRM Invitation", invitation.name)
		invitation.status = "Expired"
		invitation.key = None
		invitation.save(ignore_permissions=True)
