from unittest.mock import patch

import frappe

from crm.api.email import get_reply_all_recipients, parse_addresses
from crm.tests import CRMTestCase

MAILBOX = "crm-reply-all-mailbox@example.com"
USER_EMAIL = "crm-reply-all-user@example.com"
USER_ALIAS = "crm-reply-all-alias@example.com"
PORTAL_USER = "crm-reply-all-portal@example.com"
NO_ACCESS_USER = "crm-reply-all-no-access@example.com"


def make_user(email, roles, user_type="System User"):
	return frappe.get_doc(
		{
			"doctype": "User",
			"email": email,
			"first_name": "Reply All",
			"send_welcome_email": 0,
			"user_type": user_type,
			"roles": [{"role": role} for role in roles],
		}
	).insert(ignore_permissions=True)


def make_email(reference, sender="customer@example.com", recipients="", cc="", bcc=""):
	return frappe.get_doc(
		{
			"doctype": "Communication",
			"communication_type": "Communication",
			"communication_medium": "Email",
			"sent_or_received": "Received",
			"sender": sender,
			"recipients": recipients,
			"cc": cc,
			"bcc": bcc,
			"subject": "Offer",
			"content": "<p>Offer</p>",
			"reference_doctype": reference[0],
			"reference_name": reference[1],
		}
	).insert(ignore_permissions=True)


class TestReplyAllRecipients(CRMTestCase):
	def setUp(self):
		# the role rights are cached per doctype; a test that changes them must not leave them behind
		self.addCleanup(frappe.clear_cache, doctype="CRM Lead")
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		frappe.set_user("Administrator")

		self.agent = make_user(USER_EMAIL, ["Sales User"])
		self.agent.append("user_emails", {"email_account": self.make_account(USER_ALIAS, "CRM Reply All Alias").name})
		self.agent.save(ignore_permissions=True)
		self.make_account(MAILBOX, "CRM Reply All Mailbox")
		# a Sales User sees the leads they own
		self.lead = frappe.get_doc(
			{
				"doctype": "CRM Lead",
				"first_name": "Reply All",
				"email": "customer@example.com",
				"lead_owner": USER_EMAIL,
			}
		).insert(ignore_permissions=True)
		self.reference = ("CRM Lead", self.lead.name)

	def make_account(self, address, name):
		return frappe.get_doc(
			{
				"doctype": "Email Account",
				"email_account_name": name,
				"email_id": address,
				"enable_outgoing": 1,
				"smtp_server": "localhost",
				"smtp_port": 25,
				"password": "unused",
			}
		).insert(ignore_permissions=True)

	def recipients_of(self, communication, user=USER_EMAIL, reply_all=True):
		frappe.set_user(user)
		return get_reply_all_recipients(communication.name, reply_all=reply_all)

	def test_sender_and_recipients_without_own_addresses_and_mailboxes(self):
		email = make_email(
			self.reference,
			recipients=f"{USER_EMAIL}, {MAILBOX}, partner@example.com",
			cc=f"boss@example.com, {USER_ALIAS}, {MAILBOX}",
			bcc="secret@example.com",
		)

		self.assertEqual(
			self.recipients_of(email),
			{
				"to": ["customer@example.com", "partner@example.com"],
				"cc": ["boss@example.com"],
				"bcc": ["secret@example.com"],
			},
		)

	def test_own_mailbox_as_sender_leaves_the_original_recipients(self):
		email = make_email(self.reference, sender=MAILBOX, recipients="customer@example.com", cc="boss@example.com")

		result = self.recipients_of(email)

		self.assertEqual(result["to"], ["customer@example.com"])
		self.assertEqual(result["cc"], ["boss@example.com"])

	def test_plain_reply_to_a_mailbox_sent_email_goes_to_the_customer(self):
		# an outgoing mail carries the brand mailbox as sender; a plain reply must not go back to our own mailbox
		email = make_email(
			self.reference,
			sender=MAILBOX,
			recipients="customer@example.com",
			cc="boss@example.com",
			bcc="secret@example.com",
		)

		self.assertEqual(
			self.recipients_of(email, reply_all=False),
			{"to": ["customer@example.com"], "cc": [], "bcc": []},
		)

	def test_plain_reply_to_a_received_email_goes_to_its_sender_only(self):
		email = make_email(
			self.reference,
			recipients=f"{MAILBOX}, partner@example.com",
			cc="boss@example.com",
		)

		self.assertEqual(
			self.recipients_of(email, reply_all=False),
			{"to": ["customer@example.com"], "cc": [], "bcc": []},
		)

	def test_plain_reply_with_only_own_addresses_answers_the_sender_again(self):
		email = make_email(self.reference, sender=MAILBOX, recipients=USER_EMAIL)

		self.assertEqual(self.recipients_of(email, reply_all=False)["to"], [MAILBOX])

	def test_plain_reply_has_the_same_permission_check(self):
		make_user(NO_ACCESS_USER, ["Sales User"])
		email = make_email(self.reference, recipients=MAILBOX)

		with self.assertRaises(frappe.PermissionError):
			self.recipients_of(email, NO_ACCESS_USER, reply_all=False)

	def test_group_address_stays_and_named_addresses_are_split_correctly(self):
		email = make_email(
			self.reference,
			recipients='"Sales, Team" <sales-group@example.com>',
		)

		self.assertEqual(
			self.recipients_of(email)["to"],
			["customer@example.com", "sales-group@example.com"],
		)

	def test_duplicates_are_removed_ignoring_case_and_cc_does_not_repeat_to(self):
		email = make_email(
			self.reference,
			sender="Customer@Example.com",
			recipients="CUSTOMER@example.com, partner@example.com",
			cc="Partner@Example.com, boss@example.com, BOSS@example.com",
		)

		result = self.recipients_of(email)

		self.assertEqual(result["to"], ["Customer@Example.com", "partner@example.com"])
		self.assertEqual(result["cc"], ["boss@example.com"])

	def test_only_own_addresses_answer_the_sender_again(self):
		email = make_email(self.reference, sender=MAILBOX, recipients=USER_EMAIL)

		self.assertEqual(self.recipients_of(email)["to"], [MAILBOX, USER_EMAIL])

	def test_missing_cc_bcc_and_recipients_are_fine(self):
		email = make_email(self.reference)

		self.assertEqual(
			self.recipients_of(email), {"to": ["customer@example.com"], "cc": [], "bcc": []}
		)

	def test_a_failing_mailbox_lookup_is_an_error_not_a_silent_answer(self):
		email = make_email(self.reference, recipients=MAILBOX)
		frappe.set_user(USER_EMAIL)

		real = frappe.get_all

		def get_all(doctype, *args, **kwargs):
			if doctype == "Email Account":
				raise Exception("boom")
			return real(doctype, *args, **kwargs)

		with patch("crm.api.email.frappe.get_all", get_all), self.assertRaises(Exception):
			get_reply_all_recipients(email.name)

	def test_user_without_access_to_the_record_is_refused(self):
		# a Sales User sees only their own and assigned leads
		make_user(NO_ACCESS_USER, ["Sales User"])
		email = make_email(self.reference, recipients=MAILBOX)

		with self.assertRaises(frappe.PermissionError):
			self.recipients_of(email, NO_ACCESS_USER)

	def test_user_without_any_crm_role_is_refused(self):
		make_user(NO_ACCESS_USER, ["Desk User"])
		email = make_email(self.reference, recipients=MAILBOX)

		with self.assertRaises(frappe.PermissionError):
			self.recipients_of(email, NO_ACCESS_USER)

	def test_portal_user_gets_nothing(self):
		# Frappe turns a user with a desk role into a System User, so a user who has the right on the record
		# but is a Website User is built by hand
		make_user(PORTAL_USER, ["Sales User"])
		frappe.db.set_value("CRM Lead", self.lead.name, "lead_owner", PORTAL_USER)
		frappe.db.set_value("User", PORTAL_USER, "user_type", "Website User")
		frappe.clear_document_cache("User", PORTAL_USER)
		email = make_email(self.reference, recipients=MAILBOX)

		with self.assertRaises(frappe.PermissionError):
			self.recipients_of(email, PORTAL_USER)

		# the user type is what refused it: the same user as a System User is let through
		frappe.db.set_value("User", PORTAL_USER, "user_type", "System User")
		frappe.clear_document_cache("User", PORTAL_USER)
		self.assertEqual(self.recipients_of(email, PORTAL_USER)["to"], ["customer@example.com"])

	def test_user_without_desk_roles_gets_nothing(self):
		make_user(PORTAL_USER, ["Customer"], user_type="Website User")
		email = make_email(self.reference, recipients=MAILBOX)

		with self.assertRaises(frappe.PermissionError):
			self.recipients_of(email, PORTAL_USER)

	def test_guest_gets_nothing(self):
		email = make_email(self.reference, recipients=MAILBOX)

		with self.assertRaises(frappe.PermissionError):
			self.recipients_of(email, "Guest")

	def test_owner_who_may_only_read_the_record_is_refused(self):
		# core needs the `email` right to send on the record, so reply-all needs it too
		if not frappe.db.exists("Role", "CRM Reply All Reader"):
			frappe.get_doc({"doctype": "Role", "role_name": "CRM Reply All Reader"}).insert(ignore_permissions=True)
		frappe.get_doc(
			{
				"doctype": "Custom DocPerm",
				"parent": "CRM Lead",
				"parenttype": "DocType",
				"parentfield": "permissions",
				"role": "CRM Reply All Reader",
				"permlevel": 0,
				"read": 1,
				"email": 0,
			}
		).insert(ignore_permissions=True)
		frappe.clear_cache(doctype="CRM Lead")
		make_user(NO_ACCESS_USER, ["CRM Reply All Reader"])
		frappe.db.set_value("CRM Lead", self.lead.name, "lead_owner", NO_ACCESS_USER)
		email = make_email(self.reference, recipients=MAILBOX)

		frappe.set_user(NO_ACCESS_USER)
		self.assertTrue(frappe.has_permission("CRM Lead", "read", self.lead.name))
		with self.assertRaises(frappe.PermissionError):
			get_reply_all_recipients(email.name)

	def test_email_without_a_record_or_unknown_email_is_refused(self):
		email = make_email(self.reference, recipients=MAILBOX)
		frappe.db.set_value("Communication", email.name, "reference_name", "does-not-exist")

		with self.assertRaises(frappe.PermissionError):
			self.recipients_of(email)
		with self.assertRaises(frappe.PermissionError):
			frappe.set_user(USER_EMAIL)
			get_reply_all_recipients("no-such-communication")

	def test_a_group_header_turns_into_its_member_addresses(self):
		self.assertEqual(
			parse_addresses('Friends: a@example.com, "B, C" <b@example.com>;, d@example.com'),
			["a@example.com", "b@example.com", "d@example.com"],
		)
		self.assertEqual(parse_addresses("undisclosed-recipients:;"), [])
		self.assertEqual(parse_addresses(None), [])
