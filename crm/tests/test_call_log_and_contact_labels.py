from unittest.mock import patch

import frappe
from frappe.model.meta import Meta

from crm.api.call_log import call_log_prefill_enabled, get_prefill_enabled, search_users
from crm.api.contact import (
	contact_label_support,
	create_new,
	get_label_support,
	search_emails,
	set_label,
)
from crm.fcrm.doctype.crm_deal.api import get_deal_contacts
from crm.tests import CRMTestCase
from crm.tests.test_email_threading import patch_field_removed, patch_setting


def patch_fields_removed(doctype, fieldname):
	"""`fieldname` is gone from `doctype`, as if its Custom Field had been deleted."""
	original = Meta.has_field

	def has_field(self, name):
		if self.name == doctype and name == fieldname:
			return False
		return original(self, name)

	return patch.object(Meta, "has_field", has_field)


class CRMContactLabelCase(CRMTestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		self.contact = frappe.get_doc(
			{
				"doctype": "Contact",
				"first_name": "Label",
				"last_name": "Probe",
				"email_ids": [
					{"email_id": "label.main@example.com", "is_primary": 1},
					{"email_id": "label.books@example.com", "label": "accounting"},
				],
				"phone_nos": [
					{"phone": "+36301110000", "is_primary_mobile_no": 1},
					{"phone": "+36302220000", "label": "wife"},
				],
			}
		).insert(ignore_permissions=True)

	def row(self, table, value_field, value):
		contact = frappe.get_doc("Contact", self.contact.name)
		return next(r for r in contact.get(table) if r.get(value_field) == value)


class TestContactLabelSupport(CRMContactLabelCase):
	def test_the_label_fields_are_shipped(self):
		self.assertTrue(frappe.get_meta("Contact Email").has_field("label"))
		self.assertTrue(frappe.get_meta("Contact Phone").has_field("label"))

	def test_supported_by_default(self):
		self.assertEqual(contact_label_support(), {"email": True, "phone": True})
		self.assertEqual(get_label_support(), {"email": True, "phone": True})

	def test_switched_off(self):
		with patch_setting("show_contact_labels", 0):
			self.assertEqual(contact_label_support(), {"email": False, "phone": False})

	def test_a_setting_that_was_never_stored_means_the_default(self):
		with patch_setting("show_contact_labels", None):
			self.assertEqual(contact_label_support(), {"email": True, "phone": True})

	def test_removed_switch_turns_the_labels_off(self):
		with patch_field_removed("show_contact_labels"):
			self.assertEqual(contact_label_support(), {"email": False, "phone": False})

	def test_unreadable_switch_turns_the_labels_off_and_logs(self):
		with (
			patch_setting("show_contact_labels", error=frappe.DoesNotExistError("gone")),
			patch("frappe.log_error") as log_error,
		):
			self.assertEqual(contact_label_support(), {"email": False, "phone": False})
		log_error.assert_called_once()

	def test_a_missing_label_field_turns_off_only_its_table(self):
		with patch_fields_removed("Contact Email", "label"):
			self.assertEqual(contact_label_support(), {"email": False, "phone": True})
		with patch_fields_removed("Contact Phone", "label"):
			self.assertEqual(contact_label_support(), {"email": True, "phone": False})


class TestSetLabel(CRMContactLabelCase):
	def test_sets_and_clears_an_email_label(self):
		set_label(self.contact.name, "email", "label.main@example.com", " the boss ")
		self.assertEqual(self.row("email_ids", "email_id", "label.main@example.com").label, "the boss")
		set_label(self.contact.name, "email", "label.main@example.com", "")
		self.assertFalse(self.row("email_ids", "email_id", "label.main@example.com").label)

	def test_sets_a_phone_label_by_either_field_name(self):
		set_label(self.contact.name, "mobile_no", "+36301110000", "work")
		set_label(self.contact.name, "phone", "+36302220000", "home")
		self.assertEqual(self.row("phone_nos", "phone", "+36301110000").label, "work")
		self.assertEqual(self.row("phone_nos", "phone", "+36302220000").label, "home")

	def test_unknown_address_is_an_error(self):
		with self.assertRaises(frappe.ValidationError):
			set_label(self.contact.name, "email", "nobody@example.com", "x")

	def test_invalid_field_is_an_error(self):
		with self.assertRaises(frappe.ValidationError):
			set_label(self.contact.name, "address", "x", "x")

	def test_too_long_label_is_an_error(self):
		with self.assertRaises(frappe.ValidationError):
			set_label(self.contact.name, "email", "label.main@example.com", "x" * 141)

	def test_switched_off_is_an_error(self):
		with patch_setting("show_contact_labels", 0), self.assertRaises(frappe.ValidationError):
			set_label(self.contact.name, "email", "label.main@example.com", "x")

	def test_removed_label_field_is_an_error_and_not_a_crash(self):
		with patch_fields_removed("Contact Email", "label"), self.assertRaises(frappe.ValidationError):
			set_label(self.contact.name, "email", "label.main@example.com", "x")

	def test_needs_write_permission(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			set_label(self.contact.name, "email", "label.main@example.com", "x")


class TestCreateNewWithLabel(CRMContactLabelCase):
	def test_new_email_and_phone_keep_their_label(self):
		create_new(self.contact.name, "email", "label.new@example.com", " ops ")
		create_new(self.contact.name, "phone", "+36303330000", "night")
		self.assertEqual(self.row("email_ids", "email_id", "label.new@example.com").label, "ops")
		self.assertEqual(self.row("phone_nos", "phone", "+36303330000").label, "night")

	def test_without_a_label_it_works_as_before(self):
		create_new(self.contact.name, "email", "label.plain@example.com")
		self.assertFalse(self.row("email_ids", "email_id", "label.plain@example.com").label)

	def test_the_label_is_dropped_when_labels_are_off(self):
		with patch_setting("show_contact_labels", 0):
			create_new(self.contact.name, "email", "label.off@example.com", "ops")
		self.assertFalse(self.row("email_ids", "email_id", "label.off@example.com").label)

	def test_the_label_is_dropped_when_the_field_is_missing(self):
		with patch_fields_removed("Contact Phone", "label"):
			create_new(self.contact.name, "phone", "+36304440000", "night")
		self.assertFalse(self.row("phone_nos", "phone", "+36304440000").label)


class TestSearchEmailsWithLabels(CRMContactLabelCase):
	def emails(self, txt):
		return {row[1]: row for row in search_emails(txt) if row[2] == self.contact.name}

	def test_offers_every_address_with_its_label(self):
		found = self.emails("Label Probe")
		self.assertEqual(set(found), {"label.main@example.com", "label.books@example.com"})
		self.assertEqual(found["label.books@example.com"][3], "accounting")
		self.assertEqual(found["label.main@example.com"][3], "")

	def test_finds_a_contact_by_a_secondary_address(self):
		found = self.emails("label.books")
		self.assertIn("label.books@example.com", found)
		self.assertIn("label.main@example.com", found)

	def test_off_returns_the_plain_rows(self):
		with patch_setting("show_contact_labels", 0):
			rows = [row for row in search_emails("Label Probe") if row[2] == self.contact.name]
		self.assertEqual([row[1] for row in rows], ["label.main@example.com"])
		self.assertEqual(len(rows[0]), 3)

	def test_missing_label_field_returns_the_plain_rows(self):
		with patch_fields_removed("Contact Email", "label"):
			rows = [row for row in search_emails("Label Probe") if row[2] == self.contact.name]
		self.assertEqual([row[1] for row in rows], ["label.main@example.com"])
		self.assertEqual(len(rows[0]), 3)


class TestDealContactLabels(CRMContactLabelCase):
	def setUp(self):
		super().setUp()
		self.deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"organization_name": "Label Org",
				"contacts": [{"contact": self.contact.name, "is_primary": 1}],
			}
		).insert(ignore_permissions=True)

	def test_the_labels_of_the_primary_address_and_number_come_with_the_contact(self):
		set_label(self.contact.name, "email", "label.main@example.com", "boss")
		set_label(self.contact.name, "phone", "+36301110000", "work")
		contact = get_deal_contacts(self.deal.name)[0]
		self.assertEqual(contact["email_label"], "boss")
		self.assertEqual(contact["mobile_label"], "work")

	def test_no_label_keys_when_labels_are_off(self):
		with patch_setting("show_contact_labels", 0):
			contact = get_deal_contacts(self.deal.name)[0]
		self.assertNotIn("email_label", contact)
		self.assertNotIn("mobile_label", contact)
		self.assertFalse(any("label" in row for row in contact["email_ids"] + contact["phone_nos"]))

	def test_every_row_of_the_dropdown_carries_its_label(self):
		contact = get_deal_contacts(self.deal.name)[0]
		self.assertEqual(
			{row["email_id"]: row["label"] for row in contact["email_ids"]},
			{"label.main@example.com": "", "label.books@example.com": "accounting"},
		)
		self.assertEqual(
			{row["phone"]: row["label"] for row in contact["phone_nos"]},
			{"+36301110000": "", "+36302220000": "wife"},
		)


class TestCallLogUserSearch(CRMTestCase):
	def setUp(self):
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		self.agent = self.make_user(
			"calllog.agent@example.com", "Calllog Agent", "+36305550001", "Sales User"
		)
		self.other = self.make_user("calllog.plain@example.com", "Calllog Plain", "+36305550002", None)
		self.disabled = self.make_user("calllog.off@example.com", "Calllog Off", "+36305550003", "Sales User")
		frappe.db.set_value("User", self.disabled, "enabled", 0)

	def make_user(self, email, full_name, mobile_no, role):
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": full_name.split()[0],
				"last_name": full_name.split()[1],
				"mobile_no": mobile_no,
				"send_welcome_email": 0,
				"roles": [{"role": role}] if role else [],
			}
		).insert(ignore_permissions=True)
		return user.name

	def search(self, txt):
		return [row[0] for row in search_users("User", txt, "name", 0, 10, {})]

	def test_finds_a_crm_user_by_name_email_or_phone(self):
		self.assertEqual(self.search("Calllog Agent"), [self.agent])
		self.assertEqual(self.search("calllog.agent@"), [self.agent])
		self.assertEqual(self.search("5550001"), [self.agent])

	def test_gives_the_phone_with_the_row(self):
		self.assertEqual(search_users("User", "calllog.agent", "name", 0, 10, {})[0][1], "+36305550001")

	def test_skips_disabled_users_and_users_without_a_crm_role(self):
		self.assertEqual(self.search("5550002"), [])
		self.assertEqual(self.search("5550003"), [])

	def test_an_empty_search_lists_users_page_by_page(self):
		self.assertEqual(len(search_users("User", "", "name", 0, 1, {})), 1)

	def test_a_user_without_a_crm_role_cannot_search(self):
		frappe.set_user(self.other)
		with self.assertRaises(frappe.PermissionError):
			search_users("User", "Calllog", "name", 0, 10, {})


class TestCallLogPrefillSetting(CRMTestCase):
	def setUp(self):
		self.addCleanup(frappe.set_user, "Administrator")

	def test_on_by_default(self):
		self.assertTrue(call_log_prefill_enabled())
		self.assertTrue(get_prefill_enabled())

	def test_switched_off(self):
		with patch_setting("prefill_call_log", 0):
			self.assertFalse(call_log_prefill_enabled())

	def test_a_setting_that_was_never_stored_means_the_default(self):
		with patch_setting("prefill_call_log", None):
			self.assertTrue(call_log_prefill_enabled())

	def test_removed_switch_is_off(self):
		with patch_field_removed("prefill_call_log"):
			self.assertFalse(call_log_prefill_enabled())

	def test_unreadable_switch_is_off_and_logged(self):
		with (
			patch_setting("prefill_call_log", error=frappe.DoesNotExistError("gone")),
			patch("frappe.log_error") as log_error,
		):
			self.assertFalse(call_log_prefill_enabled())
		log_error.assert_called_once()

	def test_a_user_without_a_crm_role_cannot_ask(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			get_prefill_enabled()
