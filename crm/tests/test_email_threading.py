import email
from unittest.mock import patch

import frappe
from frappe.core.doctype.communication.email import make
from frappe.utils import add_days, now_datetime

from crm.api.activities import get_activities
from crm.api.email import (
	cancel_scheduled_email,
	find_thread_target,
	get_own_email_addresses,
	get_thread_target,
)
from crm.tests import CRMTestCase


def make_communication(lead, subject, message_id, when, sent_or_received="Received", **extra):
	return frappe.get_doc(
		{
			"doctype": "Communication",
			"communication_type": "Communication",
			"communication_medium": "Email",
			"sent_or_received": sent_or_received,
			"sender": "customer@example.com",
			"recipients": "team@example.com",
			"subject": subject,
			"content": f"<p>{subject}</p>",
			"reference_doctype": "CRM Lead",
			"reference_name": lead,
			"message_id": message_id,
			"communication_date": when,
			**extra,
		}
	).insert(ignore_permissions=True)


def patch_field_removed(fieldname):
	"""FCRM Settings as if `fieldname` had been customised away."""
	from frappe.model.meta import Meta

	original = Meta.has_field

	def has_field(self, name):
		if self.name == "FCRM Settings" and name == fieldname:
			return False
		return original(self, name)

	return patch.object(Meta, "has_field", has_field)


def patch_setting(fieldname, value=None, error=None):
	"""Make one FCRM Settings field read as `value` (None: nothing stored) or fail, without touching the
	database: the tests then cannot collide with anything else that writes to the settings."""
	original = frappe.db.get_single_value

	def get_single_value(doctype, field, *args, **kwargs):
		if (doctype, field) != ("FCRM Settings", fieldname):
			return original(doctype, field, *args, **kwargs)
		if error:
			raise error
		return value

	return patch("frappe.db.get_single_value", get_single_value)


class CRMEmailThreadingCase(CRMTestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		# A site that routes outgoing mail by rules (another app) would stop these test mails
		try:
			from platform_customize.email_routing import routing
		except ImportError:
			routing = None
		if routing:
			no_routing = patch.object(routing, "active_settings", return_value=None)
			no_routing.start()
			self.addCleanup(no_routing.stop)
		if not frappe.db.exists("Email Account", {"default_outgoing": 1}):
			frappe.get_doc(
				{
					"doctype": "Email Account",
					"email_account_name": "_Test Threading",
					"email_id": "threading@example.com",
					"enable_outgoing": 1,
					"default_outgoing": 1,
					"no_smtp_authentication": 1,
					"smtp_server": "localhost",
				}
			).insert(ignore_permissions=True)
		self.lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Threading", "email": "customer@example.com"}
		).insert(ignore_permissions=True)

	def queued_message(self, communication_name):
		return frappe.db.get_value("Email Queue", {"communication": communication_name}, "message")

	def to_header(self, communication_name):
		"""The To header of the queued email, as a set of its addresses (Frappe does not keep their order)."""
		message = email.message_from_string(self.queued_message(communication_name))
		return {a.strip() for a in message["To"].split(",")}

	def send(self, **kwargs):
		return make(
			doctype="CRM Lead",
			name=self.lead.name,
			subject="Offer",
			content="<p>Hello</p>",
			recipients="customer@example.com",
			send_email=1,
			**kwargs,
		)["name"]


class TestOwnEmailAddresses(CRMEmailThreadingCase):
	def test_lists_the_address_of_every_email_account(self):
		name = "CRM Own Address Test"
		address = "crm-own-address-test@example.com"
		frappe.get_doc(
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
		self.addCleanup(frappe.delete_doc, "Email Account", name, force=True, ignore_permissions=True)

		self.assertIn(address, get_own_email_addresses())

	def test_empty_when_the_lookup_fails(self):
		with patch("crm.api.email.frappe.get_all", side_effect=Exception("boom")):
			self.assertEqual(get_own_email_addresses(), [])


class TestThreadTarget(CRMEmailThreadingCase):
	def test_no_thread_without_emails(self):
		self.assertIsNone(find_thread_target("CRM Lead", self.lead.name))
		self.assertIsNone(get_thread_target("CRM Lead", self.lead.name))

	def test_newest_email_with_message_id_is_the_target(self):
		make_communication(self.lead.name, "First", "first@example.com", "2026-01-01 10:00:00")
		newest = make_communication(self.lead.name, "Second", "second@example.com", "2026-01-02 10:00:00")
		make_communication(self.lead.name, "No id", None, "2026-01-03 10:00:00")

		self.assertEqual(
			get_thread_target("CRM Lead", self.lead.name), {"name": newest.name, "subject": "Second"}
		)

	def test_scheduled_email_is_not_a_target(self):
		sent = make_communication(self.lead.name, "Sent", "sent@example.com", "2026-01-01 10:00:00")
		self.send(send_after=add_days(now_datetime(), 1))

		self.assertEqual(find_thread_target("CRM Lead", self.lead.name).name, sent.name)

	def test_deal_continues_the_thread_of_its_lead(self):
		first = make_communication(self.lead.name, "Offer", "offer@example.com", "2026-01-01 10:00:00")
		deal = frappe.get_doc({"doctype": "CRM Deal", "lead": self.lead.name}).insert(ignore_permissions=True)

		self.assertEqual(find_thread_target("CRM Deal", deal.name).name, first.name)

	def test_other_doctypes_are_refused(self):
		with self.assertRaises(frappe.PermissionError):
			get_thread_target("User", "Administrator")


class TestInReplyTo(CRMEmailThreadingCase):
	def test_reply_carries_the_in_reply_to_header(self):
		original = make_communication(self.lead.name, "Offer", "offer-1@example.com", "2026-01-01 10:00:00")

		name = self.send(in_reply_to=original.name)

		self.assertEqual(frappe.db.get_value("Communication", name, "in_reply_to"), original.name)
		self.assertIn("In-Reply-To: <offer-1@example.com>", self.queued_message(name))

	def test_new_thread_has_no_in_reply_to(self):
		make_communication(self.lead.name, "Offer", "offer-1@example.com", "2026-01-01 10:00:00")

		name = self.send()

		self.assertNotIn("In-Reply-To", self.queued_message(name))

	def test_reply_to_an_email_without_message_id_threads_to_the_newest_one_that_has_it(self):
		threadable = make_communication(self.lead.name, "Offer", "offer-1@example.com", "2026-01-01 10:00:00")
		without_id = make_communication(self.lead.name, "Portal", None, "2026-01-02 10:00:00")

		name = self.send(in_reply_to=without_id.name)

		self.assertEqual(frappe.db.get_value("Communication", name, "in_reply_to"), threadable.name)
		self.assertIn("In-Reply-To: <offer-1@example.com>", self.queued_message(name))

	def test_reply_to_an_email_without_message_id_in_an_empty_thread_goes_out_unthreaded(self):
		without_id = make_communication(self.lead.name, "Portal", None, "2026-01-02 10:00:00")

		name = self.send(in_reply_to=without_id.name)

		self.assertIsNone(frappe.db.get_value("Communication", name, "in_reply_to"))
		self.assertNotIn("In-Reply-To", self.queued_message(name))

	def test_cancelled_scheduled_email_keeps_its_thread(self):
		original = make_communication(self.lead.name, "Offer", "offer-1@example.com", "2026-01-01 10:00:00")
		name = self.send(in_reply_to=original.name, send_after=add_days(now_datetime(), 1))

		self.assertEqual(cancel_scheduled_email(name)["in_reply_to"], original.name)


class TestExposeRecipients(CRMEmailThreadingCase):
	def send_to_two(self):
		return make(
			doctype="CRM Lead",
			name=self.lead.name,
			subject="Offer",
			content="<p>Hello</p>",
			recipients="one@example.com, two@example.com",
			cc="copy@example.com",
			send_email=1,
		)["name"]

	ALL_RECIPIENTS = frozenset({"one@example.com", "two@example.com"})

	def test_default_lists_every_recipient_in_the_to_header(self):
		self.assertEqual(self.to_header(self.send_to_two()), self.ALL_RECIPIENTS)

	def test_switched_off_hides_the_other_recipients_but_keeps_cc(self):
		with patch_setting("expose_recipients", 0):
			name = self.send_to_two()

		self.assertEqual(self.to_header(name), {"<!--recipient-->"})
		self.assertIn("CC: copy@example.com", self.queued_message(name))

	def test_switch_only_applies_to_crm_records(self):
		todo = frappe.get_doc({"doctype": "ToDo", "description": "Not a CRM record"}).insert(
			ignore_permissions=True
		)
		with patch_setting("expose_recipients", 0):
			communication = make(
				doctype="ToDo",
				name=todo.name,
				subject="Other",
				content="<p>Hello</p>",
				recipients="one@example.com, two@example.com",
				send_email=1,
			)["name"]

		self.assertEqual(self.to_header(communication), self.ALL_RECIPIENTS)

	def test_missing_setting_keeps_the_core_behaviour(self):
		# nothing stored for the field: Singles has no value to return
		with patch_setting("expose_recipients"):
			name = self.send_to_two()

		self.assertEqual(self.to_header(name), self.ALL_RECIPIENTS)

	def test_removed_field_keeps_the_core_behaviour(self):
		with patch_field_removed("expose_recipients"), patch_setting("expose_recipients", 0):
			name = self.send_to_two()

		self.assertEqual(self.to_header(name), self.ALL_RECIPIENTS)

	def test_unreadable_setting_keeps_the_core_behaviour(self):
		with patch_setting("expose_recipients", error=frappe.db.OperationalError("boom")):
			name = self.send_to_two()

		self.assertEqual(self.to_header(name), self.ALL_RECIPIENTS)


class TestEmailTimelinePaging(CRMEmailThreadingCase):
	def setUp(self):
		super().setUp()
		for i in range(30):
			make_communication(
				self.lead.name,
				f"Mail {i:02d}",
				f"mail-{i}@example.com",
				f"2026-03-{i + 1:02d} 10:00:00",
			)

	def email_subjects(self, **kwargs):
		activities, *_rest, emails = get_activities(self.lead.name, **kwargs)
		subjects = [a["data"]["subject"] for a in activities if a["activity_type"] == "communication"]
		return subjects, emails

	def test_all_emails_load_past_the_old_cut_of_21(self):
		subjects, emails = self.email_subjects()

		self.assertEqual(len(subjects), 30)
		self.assertFalse(emails["has_more"])

	def test_pages_load_newest_first_and_report_what_is_left(self):
		with patch_setting("timeline_emails_page_size", 12):
			subjects, emails = self.email_subjects()
			self.assertEqual(len(subjects), 12)
			self.assertEqual(set(subjects), {f"Mail {i:02d}" for i in range(18, 30)})
			self.assertEqual((emails["has_more"], emails["limit"], emails["page_size"]), (True, 12, 12))

			subjects, emails = self.email_subjects(emails_limit=24)
			self.assertEqual(len(subjects), 24)
			self.assertTrue(emails["has_more"])

			subjects, emails = self.email_subjects(emails_limit=36)
			self.assertEqual(len(subjects), 30)
			self.assertFalse(emails["has_more"])

	def test_zero_loads_everything(self):
		with patch_setting("timeline_emails_page_size", 0):
			subjects, emails = self.email_subjects()

		self.assertEqual(len(subjects), 30)
		self.assertEqual((emails["has_more"], emails["limit"]), (False, None))

	def test_unset_setting_falls_back_to_the_default_page(self):
		with patch_setting("timeline_emails_page_size"):
			_, emails = self.email_subjects()

		self.assertEqual(emails["page_size"], 50)

	def test_removed_field_falls_back_to_the_default_page(self):
		with patch_field_removed("timeline_emails_page_size"), patch_setting("timeline_emails_page_size", 0):
			_, emails = self.email_subjects()

		self.assertEqual(emails["page_size"], 50)

	def test_unreadable_setting_falls_back_to_the_default_page(self):
		with patch_setting("timeline_emails_page_size", error=frappe.db.OperationalError("boom")):
			_, emails = self.email_subjects()

		self.assertEqual(emails["page_size"], 50)

	def test_deal_reports_older_emails_of_its_lead(self):
		deal = frappe.get_doc({"doctype": "CRM Deal", "lead": self.lead.name}).insert(ignore_permissions=True)

		with patch_setting("timeline_emails_page_size", 10):
			activities, *_rest, emails = get_activities(deal.name)

		self.assertTrue(emails["has_more"])
		self.assertEqual(len([a for a in activities if a["activity_type"] == "communication"]), 10)
