"""Copying a CRM Lead (setting "Allow Copying a Lead" of FCRM Settings).

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_lead_copy`). Every test rolls back; the
setting is switched on per test.
"""

from unittest.mock import patch

import frappe
from frappe.automation_engine import runner
from frappe.automation_engine.registry import clear_automation_cache

from crm.api import lead_copy as lead_copy_api
from crm.automation.reference_flows import email_step, ensure_email_templates, flow
from crm.tests import CRMTestCase
from crm.utils import lead_copy

SETTINGS = "FCRM Settings"
LEAD = "CRM Lead"


class LeadCopyCase(CRMTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(clear_automation_cache)

	def enable(self, fields=(), enabled=1):
		settings = frappe.get_single(SETTINGS)
		settings.enable_lead_copy = enabled
		settings.set("lead_copy_fields", [{"field_name": name} for name in fields])
		settings.flags.ignore_validate = True
		settings.save(ignore_permissions=True)

	def make_lead(self, **values):
		doc = {
			"doctype": LEAD,
			"first_name": "Copy",
			"last_name": frappe.generate_hash(length=6),
			"email": f"copy-{frappe.generate_hash(length=6)}@example.com",
			"organization": "Copy Org",
			"no_of_employees": "11-50",
			**values,
		}
		return frappe.get_doc(doc).insert(ignore_permissions=True)

	def lead_count(self):
		return frappe.db.count(LEAD)

	def make_user(self, roles):
		email = f"copy-{frappe.generate_hash(length=8)}@example.com"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Copy",
				"send_welcome_email": 0,
				"roles": [{"role": role} for role in roles],
			}
		).insert(ignore_permissions=True)
		return email


class TestCopyLead(LeadCopyCase):
	def test_copying_is_off_by_default(self):
		self.enable(enabled=0)
		lead = self.make_lead()
		self.assertFalse(lead_copy.can_copy(lead.name))
		self.assertFalse(lead_copy_api.can_copy_lead())
		self.assertEqual(lead_copy_api.get_lead_copy_options(lead.name)["enabled"], False)
		before = self.lead_count()
		with self.assertRaises(frappe.ValidationError):
			lead_copy_api.copy_lead(lead.name)
		self.assertEqual(self.lead_count(), before)

	def test_a_copy_has_the_data_of_the_source_and_none_of_its_history(self):
		self.enable()
		lead = self.make_lead(facebook="fb-page", lost_notes="stale", lead_score=7)
		lead.append(
			"products",
			{"product_code": self.make_product(), "product_name": "Copy product", "qty": 2, "rate": 50},
		)
		lead.save(ignore_permissions=True)
		other_status = frappe.get_all("CRM Lead Status", {"name": ["!=", lead.status]}, pluck="name")[0]
		lead.reload()
		lead.status = other_status
		lead.save(ignore_permissions=True)
		frappe.db.set_value(
			LEAD,
			lead.name,
			{
				"converted": 1,
				"first_responded_on": "2026-01-01 10:00:00",
				"last_inbound_at": "2026-01-01 09:00:00",
				"last_outbound_at": "2026-01-01 10:00:00",
				"awaiting_reply_since": "2026-01-01 11:00:00",
			},
		)

		name = lead_copy_api.copy_lead(lead.name)

		copy = frappe.get_doc(LEAD, name)
		self.assertNotEqual(copy.name, lead.name)
		self.assertEqual(copy.copied_from, lead.name)
		self.assertEqual(
			(copy.first_name, copy.last_name, copy.email), (lead.first_name, lead.last_name, lead.email)
		)
		self.assertEqual(copy.organization, "Copy Org")
		self.assertEqual(copy.no_of_employees, "11-50")
		self.assertEqual(
			[(row.product_code, row.qty) for row in copy.products], [(lead.products[0].product_code, 2)]
		)
		self.assertEqual(copy.status, frappe.get_all("CRM Lead Status", {"name": "New"}, pluck="name")[0])
		self.assertFalse(copy.converted)
		self.assertFalse(copy.first_responded_on)
		self.assertFalse(copy.last_inbound_at or copy.last_outbound_at or copy.awaiting_reply_since)
		self.assertEqual(copy.lead_score, 0)
		self.assertFalse(copy.lost_notes)
		self.assertFalse(copy.facebook, "a no_copy field stays empty")
		self.assertEqual(
			len(copy.status_change_log), len(self.make_lead().status_change_log), "no status history"
		)
		self.assertGreater(
			len(frappe.get_doc(LEAD, lead.name).status_change_log), len(copy.status_change_log)
		)
		# the source is untouched
		self.assertEqual(frappe.db.get_value(LEAD, lead.name, "converted"), 1)

	def test_the_likes_of_the_source_are_not_copied(self):
		self.enable()
		lead = self.make_lead()
		frappe.db.set_value(LEAD, lead.name, {"_liked_by": '["Administrator"]', "_seen": '["Administrator"]'})
		name = lead_copy_api.copy_lead(lead.name)
		liked, seen = frappe.db.get_value(LEAD, name, ["_liked_by", "_seen"])
		self.assertFalse(liked)
		self.assertFalse(seen)
		self.assertEqual(frappe.db.get_value(LEAD, lead.name, "_liked_by"), '["Administrator"]')

	def test_the_configured_fields_can_differ_and_no_other_field_can(self):
		self.enable(["no_of_employees"])
		lead = self.make_lead()
		name = lead_copy_api.copy_lead(lead.name, {"no_of_employees": "51-200"})
		self.assertEqual(frappe.db.get_value(LEAD, name, "no_of_employees"), "51-200")
		self.assertEqual(frappe.db.get_value(LEAD, lead.name, "no_of_employees"), "11-50")
		before = self.lead_count()
		for bad in (
			{"organization": "Other"},
			{"status": "Qualified"},
			{"copied_from": "X"},
			{"nonsense": 1},
		):
			with self.assertRaises(frappe.ValidationError):
				lead_copy_api.copy_lead(lead.name, bad)
		self.assertEqual(self.lead_count(), before)

	def test_changes_may_come_as_json_from_the_client(self):
		self.enable(["no_of_employees"])
		lead = self.make_lead()
		name = lead_copy_api.copy_lead(lead.name, '{"no_of_employees": "1-10"}')
		self.assertEqual(frappe.db.get_value(LEAD, name, "no_of_employees"), "1-10")
		with self.assertRaises(frappe.ValidationError):
			lead_copy_api.copy_lead(lead.name, "[1, 2]")

	def test_the_dialog_options_list_the_configured_fields_with_the_value_of_the_source(self):
		self.enable(["no_of_employees"])
		lead = self.make_lead()
		options = lead_copy_api.get_lead_copy_options(lead.name)
		self.assertTrue(options["enabled"])
		self.assertEqual(options["skipped"], [])
		(field,) = options["fields"]
		self.assertEqual(
			(field["fieldname"], field["fieldtype"], field["default"]), ("no_of_employees", "Select", "11-50")
		)
		self.assertIn("11-50", field["options"])

	def test_a_configured_field_that_no_longer_exists_is_skipped_and_reported_not_an_error(self):
		self.enable(["no_of_employees", "removed_custom_field"])
		lead = self.make_lead()
		options = lead_copy_api.get_lead_copy_options(lead.name)
		self.assertEqual([f["fieldname"] for f in options["fields"]], ["no_of_employees"])
		self.assertEqual(options["skipped"], ["removed_custom_field"])
		name = lead_copy_api.copy_lead(lead.name, {"no_of_employees": "1-10"})
		self.assertTrue(frappe.db.exists(LEAD, name))
		with self.assertRaises(frappe.ValidationError):
			lead_copy_api.copy_lead(lead.name, {"removed_custom_field": "x"})

	def test_a_failing_copy_leaves_no_lead_behind(self):
		self.enable(["no_of_employees"])
		lead = self.make_lead()
		before = self.lead_count()
		with self.assertRaises(frappe.ValidationError):
			lead_copy_api.copy_lead(lead.name, {"no_of_employees": "not an option"})
		self.assertEqual(self.lead_count(), before)
		with patch(
			"crm.fcrm.doctype.crm_lead.crm_lead.CRMLead.after_insert",
			side_effect=RuntimeError("after insert broke"),
		):
			with self.assertRaises(RuntimeError):
				lead_copy_api.copy_lead(lead.name, {"no_of_employees": "1-10"})
		self.assertEqual(self.lead_count(), before, "the half-made copy was rolled back")

	def test_a_user_who_cannot_create_or_read_leads_cannot_copy(self):
		self.enable()
		lead = self.make_lead()
		frappe.set_user(self.make_user([]))
		self.assertFalse(lead_copy_api.can_copy_lead())
		with self.assertRaises(frappe.PermissionError):
			lead_copy_api.copy_lead(lead.name)

	def test_a_sales_user_can_copy_a_lead_they_may_read(self):
		self.enable()
		lead = self.make_lead()
		user = self.make_user(["Sales User"])
		frappe.set_user(user)
		if not frappe.has_permission(LEAD, "read", lead.name):
			frappe.set_user("Administrator")
			frappe.share.add(LEAD, lead.name, user, read=1)
			frappe.set_user(user)
		self.assertTrue(lead_copy_api.can_copy_lead())
		name = lead_copy_api.copy_lead(lead.name)
		self.assertEqual(frappe.db.get_value(LEAD, name, "copied_from"), lead.name)
		self.assertEqual(frappe.db.get_value(LEAD, name, "owner"), user)

	def test_a_lead_with_copies_cannot_be_deleted_so_the_copies_keep_their_mark(self):
		self.enable()
		lead = self.make_lead()
		lead_copy_api.copy_lead(lead.name)
		with self.assertRaises(frappe.LinkExistsError):
			frappe.delete_doc(LEAD, lead.name)

	def test_a_copy_may_be_copied_again(self):
		self.enable()
		lead = self.make_lead()
		first = lead_copy_api.copy_lead(lead.name)
		second = lead_copy_api.copy_lead(first)
		self.assertEqual(frappe.db.get_value(LEAD, second, "copied_from"), first)

	def make_product(self):
		code = f"copy-{frappe.generate_hash(length=6)}"
		product = frappe.get_doc({"doctype": "CRM Product", "product_code": code, "product_name": code})
		# the product is only a row of the lead here; no ERPNext Item is wanted whatever the sync settings are
		product.flags.ignore_erpnext_sync = True
		product.insert(ignore_permissions=True)
		return code


class TestCopySettingsValidation(LeadCopyCase):
	def save(self, fields):
		settings = frappe.get_single(SETTINGS)
		settings.set("lead_copy_fields", [{"field_name": name} for name in fields])
		settings.save(ignore_permissions=True)

	def test_only_fields_the_dialog_can_ask_are_accepted_each_once(self):
		self.save(["no_of_employees", "industry"])
		for bad in (
			["no_such_field"],
			["status"],
			["converted"],
			["lead_name"],
			["no_of_employees", "no_of_employees"],
		):
			with self.assertRaises(frappe.ValidationError):
				self.save(bad)

	def test_a_field_removed_after_it_was_chosen_does_not_block_saving_the_settings(self):
		self.enable(["no_of_employees", "removed_custom_field"])
		settings = frappe.get_single(SETTINGS)
		settings.brand_name = f"Brand {frappe.generate_hash(length=6)}"
		settings.save(ignore_permissions=True)
		self.assertEqual(
			[row.field_name for row in frappe.get_single(SETTINGS).lead_copy_fields],
			["no_of_employees", "removed_custom_field"],
			"the stale row is kept and reported, not dropped",
		)
		with self.assertRaises(frappe.ValidationError):
			self.save(["no_of_employees", "removed_custom_field", "another_removed_field"])

	def test_the_settings_page_choices_are_askable_translatable_fields_of_the_lead(self):
		choices = {row["fieldname"]: row for row in lead_copy_api.get_lead_copy_field_choices()}
		self.assertIn("no_of_employees", choices)
		self.assertIn("organization", choices)
		for fieldname in (
			"status",
			"converted",
			"copied_from",
			"lead_name",
			"sla",
			"naming_series",
			"products",
		):
			self.assertNotIn(fieldname, choices)
		self.assertTrue(all(row["label"] for row in choices.values()))


class TestCopySendsNoCustomerMail(LeadCopyCase):
	"""The mails to the customer come from automation flows; the copy carries `copied_from` at insert, so a
	flow with the filter `copied_from is not set` is skipped for it while the original still fires."""

	def make_flow(self, title, filters=None):
		ensure_email_templates()
		payload = {
			**flow(title, LEAD, "Doc Created"),
			"enabled": 1,
			"actions": [email_step(1, "welcome", "CRM Web Lead Welcome")],
		}
		if filters:
			payload["filters"] = frappe.as_json(filters)
		doc = frappe.get_doc(payload).insert(ignore_permissions=True)
		clear_automation_cache()
		return doc

	def pending(self, automation):
		return frappe.get_all(
			"Automation Trigger Queue",
			filters={"automation": automation, "status": "Pending"},
			fields=["name", "ref_name"],
		)

	def run_pending(self, *automations):
		for automation in automations:
			for row in self.pending(automation):
				runner.execute_automation(row.name)

	def test_the_copy_queues_no_customer_flow_and_sends_no_mail_while_the_original_does(self):
		self.enable()
		frappe.db.delete("Automation Trigger Queue")
		customer_flow = self.make_flow("Copy test customer mail", [["copied_from", "is", "not set"]])
		unfiltered = self.make_flow("Copy test unfiltered control")

		lead = self.make_lead()
		self.assertEqual([r.ref_name for r in self.pending(customer_flow.name)], [lead.name])
		copy_name = lead_copy_api.copy_lead(lead.name)

		# the filter keeps the copy out of the customer flow; the unfiltered flow shows the engine does see the copy
		self.assertEqual([r.ref_name for r in self.pending(customer_flow.name)], [lead.name])
		self.assertEqual(
			sorted(r.ref_name for r in self.pending(unfiltered.name)), sorted([lead.name, copy_name])
		)

		# `make` is the one place the flow's email action hands a mail over (sender rules and mailboxes are data of the
		# site, so the test records what would go out instead of sending)
		with patch(
			"frappe.core.doctype.communication.email.make", return_value={"name": "COMM-TEST"}
		) as make:
			self.run_pending(customer_flow.name)
		self.assertEqual(
			[(call.kwargs["name"], call.kwargs["recipients"]) for call in make.call_args_list],
			[(lead.name, lead.email)],
			"only the original gets its mail, the copy gets none",
		)
		self.assertEqual(
			frappe.get_all(
				"Automation Run", filters={"automation": customer_flow.name}, pluck="reference_name"
			),
			[lead.name],
		)

		# the control: the unfiltered flow does mail the copy, so it is the filter that keeps the copy quiet
		with patch(
			"frappe.core.doctype.communication.email.make", return_value={"name": "COMM-TEST"}
		) as make:
			self.run_pending(unfiltered.name)
		self.assertEqual(
			sorted(call.kwargs["name"] for call in make.call_args_list), sorted([lead.name, copy_name])
		)

	def test_a_copy_is_not_enriched_from_its_website_again(self):
		self.enable()
		lead = self.make_lead(website="https://example.com")
		with patch("crm.domain_enrichment.tasks.auto_enrich_on_create") as enrich:
			name = lead_copy_api.copy_lead(lead.name)
			self.assertFalse(enrich.called, "a copy is not enriched again")
			self.make_lead(website="https://example.org")
			self.assertTrue(enrich.called, "a new lead still is")
		self.assertEqual(frappe.db.get_value(LEAD, name, "website"), "https://example.com")
