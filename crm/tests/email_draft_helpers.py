"""Shared helpers of the email draft tests (API and retention job): personas, records, files, settings.

Runs on test.localhost only. Every test rolls back; nothing here commits.
"""

from typing import Any

import frappe
from frappe.utils import add_to_date, now_datetime

from crm.tests import CRMTestCase

DRAFT = "CRM Email Draft"
SETTINGS = "FCRM Settings"
OWNER = "crm-draft-owner@example.com"
OTHER = "crm-draft-other@example.com"
MANAGER = "crm-draft-manager@example.com"
SYSTEM_MANAGER = "crm-draft-sysmgr@example.com"
PORTAL = "crm-draft-portal@example.com"
# every value explicit: a Single stores no default until it is written
ON = {
	"enable_email_drafts": 1,
	"email_draft_autosave": 1,
	"email_draft_autosave_seconds": "5",
	"email_draft_retention_days": 90,
	"email_draft_expiry_warning_days": 14,
}


def make_user(email: str, roles: list[str], user_type: str = "System User") -> None:
	if frappe.db.exists("User", email):
		return
	frappe.get_doc(
		{
			"doctype": "User",
			"email": email,
			"first_name": "Draft",
			"send_welcome_email": 0,
			"user_type": user_type,
			"roles": [{"role": role} for role in roles],
		}
	).insert(ignore_permissions=True)


def make_lead(owner: str = OWNER, **values: Any) -> str:
	doc = frappe.get_doc(
		{
			"doctype": "CRM Lead",
			"first_name": "Draft",
			"last_name": frappe.generate_hash(length=6),
			"email": f"draft-{frappe.generate_hash(length=6)}@example.com",
			"organization": "Draft Org",
			"lead_owner": owner,
			**values,
		}
	)
	return doc.insert(ignore_permissions=True).name


def make_deal(owner: str, lead: str | None = None) -> str:
	doc = frappe.get_doc(
		{"doctype": "CRM Deal", "deal_owner": owner, "organization": "Draft Org", "lead": lead}
	)
	doc.flags.ignore_mandatory = True
	doc.flags.ignore_links = True
	return doc.insert(ignore_permissions=True).name


def make_draft_values(reference: tuple[str, str], **values: Any) -> dict:
	"""The payload of `save_draft` for a record, with text in it. Override any key."""
	payload = {
		"reference_doctype": reference[0],
		"reference_name": reference[1],
		"subject": "Re: Test Lead",
		"recipients": "customer@example.com",
		"content": "<p>Dear customer, we are looking into it.</p>",
	}
	payload.update(values)
	return payload


def make_private_file(
	owner: str, reference: tuple[str, str] | None = None, content: str | None = None
) -> str:
	"""A private File owned by `owner`, attached to `reference` when given. Returns its name."""
	token = frappe.generate_hash(length=8)
	file = frappe.get_doc(
		{
			"doctype": "File",
			"file_name": f"draft-{token}.txt",
			"content": (content or f"draft attachment {token}").encode(),
			"is_private": 1,
			"attached_to_doctype": reference[0] if reference else None,
			"attached_to_name": reference[1] if reference else None,
		}
	).insert(ignore_permissions=True)
	frappe.db.set_value("File", file.name, "owner", owner)
	return file.name


def backdate_draft(name: str, days: float, **values: Any) -> None:
	"""Pretend the draft was last changed `days` ago (and set other columns, e.g. `expiry_warned_on`)."""
	frappe.db.set_value(
		DRAFT, name, {"modified": add_to_date(now_datetime(), days=-days), **values}, update_modified=False
	)


class EmailDraftCase(CRMTestCase):
	"""Personas: a sales user who owns a lead and drafts on it, another sales user who has no access to that lead,
	a sales manager, a System Manager and a portal user."""

	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		# the role rights are cached per doctype; a test that changes them must not leave them behind
		self.addCleanup(frappe.clear_cache, doctype="CRM Lead")
		frappe.set_user("Administrator")
		make_user(OWNER, ["Sales User"])
		make_user(OTHER, ["Sales User"])
		make_user(MANAGER, ["Sales Manager"])
		make_user(SYSTEM_MANAGER, ["System Manager"])
		make_user(PORTAL, [], user_type="Website User")
		frappe.db.delete(DRAFT)
		self.lead = make_lead()
		self.reference = ("CRM Lead", self.lead)

	def settings(self, **values: Any) -> None:
		"""Write settings straight to the database (rolled back after the test, no controller side effects)."""
		for fieldname, value in {**ON, **values}.items():
			frappe.db.set_single_value(SETTINGS, fieldname, value)

	def save(self, user: str = OWNER, reference: tuple[str, str] | None = None, **values: Any) -> dict:
		from crm.api.email_draft import save_draft

		with self.set_user(user):
			return save_draft(make_draft_values(reference or self.reference, **values))

	def draft(self, user: str = OWNER, reference: tuple[str, str] | None = None, **values: Any) -> str:
		result = self.save(user, reference, **values)
		self.assertEqual(result["status"], "saved", result)
		return result["name"]
