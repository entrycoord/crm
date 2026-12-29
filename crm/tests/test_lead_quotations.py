"""Quotations on a CRM Lead (setting "Quotations belong to"), their carry-over to the deal and the hooks.

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_lead_quotations`). The settings and the
custom fields they create are set up once for the class and put back afterwards; every test rolls back.
"""

from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.utils import nowdate

from crm.fcrm.doctype.crm_lead.crm_lead import convert_to_deal
from crm.fcrm.doctype.erpnext_crm_settings import erpnext_crm_settings as settings_api
from crm.integrations.erpnext import lead_quotations
from crm.tests import CRMTestCase

SETTINGS = "ERPNext CRM Settings"
COMPANY = "_Test Company"
LEAD = "CRM Lead"
DEAL = "CRM Deal"


class LeadQuotationsCase(CRMTestCase):
	"""Switches the integration on for the class, restores the settings afterwards."""

	scope = "Lead"

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		cls.original = frappe.db.get_value(
			SETTINGS,
			SETTINGS,
			["enabled", "quotation_parent", "is_erpnext_in_different_site", "erpnext_company"],
			as_dict=True,
		)
		cls.configure("Both")
		cls.item = frappe.db.get_value(
			"Item", {"is_sales_item": 1, "disabled": 0, "is_stock_item": 0}, "name"
		) or frappe.db.get_value("Item", {"is_sales_item": 1, "disabled": 0}, "name")

	@classmethod
	def tearDownClass(cls):
		frappe.db.rollback()
		for field, value in cls.original.items():
			frappe.db.set_single_value(SETTINGS, field, value)
		frappe.db.commit()
		super().tearDownClass()

	@classmethod
	def configure(cls, scope, enabled=1):
		"""Set the integration up the way saving the settings does (custom fields, link filter, form script)."""
		for field, value in {
			"enabled": enabled,
			"quotation_parent": scope,
			"is_erpnext_in_different_site": 0,
			"erpnext_company": COMPANY,
		}.items():
			frappe.db.set_single_value(SETTINGS, field, value)
		doc = frappe.get_single(SETTINGS)
		doc.add_quotation_to_option()
		doc.create_custom_fields_in_frappe_crm()
		doc.create_crm_form_script()
		frappe.db.commit()
		frappe.clear_cache(doctype="Quotation")
		frappe.clear_cache(doctype=DEAL)

	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.db.rollback)

	def set_scope(self, scope, enabled=1):
		for field, value in {"enabled": enabled, "quotation_parent": scope}.items():
			frappe.db.set_single_value(SETTINGS, field, value)

	def make_lead(self, **values):
		doc = {
			"doctype": LEAD,
			"first_name": "Quote",
			"last_name": frappe.generate_hash(length=6),
			"email": f"quote-{frappe.generate_hash(length=6)}@example.com",
			"organization": "Quote Org",
			**values,
		}
		return frappe.get_doc(doc).insert(ignore_permissions=True)

	def make_quotation(self, lead, variant=None, submit=False, **values):
		doc = frappe.get_doc(
			{
				"doctype": "Quotation",
				"quotation_to": LEAD,
				"party_name": lead.name,
				"company": COMPANY,
				"transaction_date": nowdate(),
				"order_type": "Sales",
				"currency": "USD",
				"selling_price_list": "Standard Selling",
				"items": [{"item_code": self.item, "qty": 1, "rate": 100}],
				"crm_variant": variant,
				**values,
			}
		).insert()
		if submit:
			doc.submit()
		return doc

	def make_user(self, roles):
		email = f"quote-{frappe.generate_hash(length=8)}@example.com"
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Quote",
				"send_welcome_email": 0,
				"roles": [{"role": role} for role in roles],
			}
		).insert(ignore_permissions=True)
		return email

	def listed(self, doctype, name):
		return {row["name"]: row for row in lead_quotations.get_record_quotations(doctype, name)}


class TestQuotationsOnLead(LeadQuotationsCase):
	def test_quotation_to_a_lead_gets_the_customer_name_and_the_crm_lead_link(self):
		lead = self.make_lead(organization="Quote Org")
		quotation = self.make_quotation(lead)
		self.assertEqual(quotation.crm_lead, lead.name)
		self.assertEqual(quotation.customer_name, "Quote Org")

	def test_customer_name_falls_back_to_the_lead_name_without_an_organization(self):
		lead = self.make_lead(organization=None)
		quotation = self.make_quotation(lead)
		self.assertEqual(quotation.customer_name, lead.lead_name)

	def test_several_quotations_with_variants_are_listed_for_the_lead(self):
		lead = self.make_lead()
		other = self.make_lead()
		first = self.make_quotation(lead, variant="Plain")
		second = self.make_quotation(lead, variant="Premium")
		self.make_quotation(other, variant="Not mine")
		rows = self.listed(LEAD, lead.name)
		self.assertEqual(set(rows), {first.name, second.name})
		self.assertEqual(rows[first.name]["crm_variant"], "Plain")
		self.assertEqual(rows[second.name]["crm_variant"], "Premium")
		self.assertTrue(rows[first.name]["url"].endswith(f"/quotation/{first.name}"))
		self.assertFalse(rows[first.name]["accepted"])

	def test_a_revision_is_listed_with_the_quotation_it_amends(self):
		lead = self.make_lead()
		original = self.make_quotation(lead, submit=True)
		original.cancel()
		revision = self.make_quotation(lead, amended_from=original.name)
		rows = self.listed(LEAD, lead.name)
		self.assertEqual(rows[revision.name]["amended_from"], original.name)
		self.assertEqual(rows[original.name]["docstatus"], 2)

	def test_the_link_filter_offers_crm_lead_only_while_leads_can_be_quoted(self):
		name = "Quotation-quotation_to-link_filters"
		self.assertIn(LEAD, settings_api._party_types(frappe.db.get_value("Property Setter", name, "value")))
		self.set_scope("Deal")
		frappe.get_single(SETTINGS).add_quotation_to_option()
		self.assertNotIn(
			LEAD, settings_api._party_types(frappe.db.get_value("Property Setter", name, "value"))
		)
		self.set_scope("Both")
		frappe.get_single(SETTINGS).add_quotation_to_option()
		self.assertIn(LEAD, settings_api._party_types(frappe.db.get_value("Property Setter", name, "value")))

	def test_saving_a_lead_scope_for_a_remote_erpnext_is_refused(self):
		doc = frappe.get_single(SETTINGS)
		doc.is_erpnext_in_different_site = 1
		doc.quotation_parent = "Lead"
		with self.assertRaises(frappe.ValidationError):
			doc.validate_quotation_parent()
		doc.quotation_parent = "Deal"
		doc.validate_quotation_parent()

	def test_the_create_button_script_of_the_lead_exists_and_has_an_icon(self):
		script = frappe.db.get_value("CRM Form Script", settings_api.LEAD_FORM_SCRIPT_NAME, ["dt", "script"])
		self.assertEqual(script[0], LEAD)
		self.assertIn('icon: "lucide-file-text"', script[1])
		self.assertEqual(script[1], settings_api.get_crm_lead_form_script())

	def test_create_url_carries_the_lead_and_refuses_when_leads_are_not_quoted(self):
		lead = self.make_lead()
		url = settings_api.get_lead_quotation_url(lead.name)
		self.assertIn("/quotation/new?", url)
		self.assertIn("quotation_to=CRM%20Lead", url)
		self.assertIn(f"crm_lead={lead.name}", url)
		self.assertIn(f"party_name={lead.name}", url)
		self.set_scope("Deal")
		with self.assertRaises(frappe.ValidationError):
			settings_api.get_lead_quotation_url(lead.name)

	def test_realtime_is_published_for_the_lead_and_the_deal_of_a_quotation(self):
		lead = self.make_lead()
		with patch("frappe.publish_realtime") as publish:
			self.make_quotation(lead)
		events = [
			call for call in publish.call_args_list if call.args and call.args[0] == "crm_quotation_update"
		]
		self.assertTrue(events)
		self.assertEqual(events[0].kwargs["doctype"], LEAD)
		self.assertEqual(events[0].kwargs["docname"], lead.name)
		self.assertEqual(events[0].args[1], {"crm_lead": lead.name})


class TestQuotationGates(LeadQuotationsCase):
	def gates(self, scope, user="Administrator", enabled=1):
		self.set_scope(scope, enabled)
		frappe.set_user(user)
		return lead_quotations.get_quotation_gates()

	def test_deal_scope_is_the_original_behaviour(self):
		gates = self.gates("Deal")
		self.assertEqual(gates[DEAL], {"view": True, "create": True, "problem": None})
		self.assertEqual(gates[LEAD], {"view": False, "create": False, "problem": None})

	def test_lead_scope_moves_the_create_button_to_the_lead_and_keeps_the_deal_tab_read_only(self):
		gates = self.gates("Lead")
		self.assertEqual(gates[LEAD], {"view": True, "create": True, "problem": None})
		self.assertEqual(gates[DEAL], {"view": True, "create": False, "problem": None})

	def test_both_scope_allows_both(self):
		gates = self.gates("Both")
		self.assertTrue(gates[LEAD]["create"] and gates[DEAL]["create"])

	def test_a_switched_off_integration_shows_nothing(self):
		gates = self.gates("Both", enabled=0)
		self.assertEqual(gates[LEAD], {"view": False, "create": False, "problem": None})
		self.assertEqual(gates[DEAL], {"view": False, "create": False, "problem": None})

	def test_the_gate_functions_follow_the_matrix(self):
		self.set_scope("Lead")
		self.assertTrue(settings_api.can_view_quotations("CRM Lead"))
		self.assertTrue(settings_api.can_create_quotations("CRM Lead"))
		self.assertTrue(settings_api.can_view_quotations())
		self.assertFalse(settings_api.can_create_quotations())

	def test_a_user_without_quotation_permission_sees_neither_tab_nor_button(self):
		user = self.make_user([])
		gates = self.gates("Both", user=user)
		for doctype in (LEAD, DEAL):
			self.assertFalse(gates[doctype]["view"] or gates[doctype]["create"])

	def test_a_sales_user_with_quotation_permission_sees_the_lead_tab_and_button(self):
		user = self.make_user(["Sales User"])
		gates = self.gates("Lead", user=user)
		self.assertTrue(gates[LEAD]["view"] and gates[LEAD]["create"])

	def test_listing_needs_permission_on_the_lead_and_on_quotations(self):
		lead = self.make_lead()
		self.make_quotation(lead)
		user = self.make_user([])
		frappe.set_user(user)
		with self.assertRaises(frappe.PermissionError):
			lead_quotations.get_record_quotations(LEAD, lead.name)

	def test_listing_is_empty_when_leads_are_not_quoted(self):
		lead = self.make_lead()
		self.make_quotation(lead)
		self.set_scope("Deal")
		self.assertEqual(lead_quotations.get_record_quotations(LEAD, lead.name), [])

	def test_a_missing_crm_lead_field_is_reported_not_raised(self):
		lead = self.make_lead()
		self.make_quotation(lead)
		original = lead_quotations.has_quotation_field
		with patch.object(
			lead_quotations,
			"has_quotation_field",
			side_effect=lambda f: False if f == "crm_lead" else original(f),
		):
			gates = lead_quotations.get_quotation_gates()
			self.assertEqual(gates[LEAD]["problem"], lead_quotations.PROBLEM_NO_LEAD_FIELD)
			self.assertTrue(gates[LEAD]["view"])
			self.assertFalse(gates[LEAD]["create"])
			self.assertEqual(lead_quotations.get_record_quotations(LEAD, lead.name), [])
			self.assertFalse(lead_quotations.lead_quotations_ready())
			self.assertIsNone(lead_quotations.carry_quotations_to_deal(lead.name, "NOT-A-DEAL"))
			with self.assertRaises(frappe.ValidationError):
				settings_api.get_lead_quotation_url(lead.name)

	def test_without_the_quotation_doctype_nothing_is_offered_and_nothing_breaks(self):
		lead = self.make_lead()
		real_exists = frappe.db.exists

		def exists(dt, *args, **kwargs):
			return (
				False
				if dt == "DocType" and args and args[0] == "Quotation"
				else real_exists(dt, *args, **kwargs)
			)

		with patch.object(frappe.db, "exists", side_effect=exists):
			gates = lead_quotations.get_quotation_gates()
			self.assertFalse(any(gates[d]["view"] or gates[d]["create"] for d in (LEAD, DEAL)))
			self.assertEqual(lead_quotations.get_record_quotations(LEAD, lead.name), [])
			self.assertFalse(lead_quotations.lead_quotations_ready())


class TestPartyDetailsHook(LeadQuotationsCase):
	def test_the_override_is_registered_for_the_erpnext_method(self):
		hooks = frappe.get_hooks("override_whitelisted_methods")
		self.assertIn(
			"crm.integrations.erpnext.lead_quotations.get_party_details",
			hooks["erpnext.accounts.party.get_party_details"],
		)

	def test_a_lead_party_is_answered_without_erpnexts_sql_error(self):
		lead = self.make_lead(mobile_no="+3612345678")
		details = lead_quotations.get_party_details(
			party=lead.name, party_type="CRM Lead", company=COMPANY, doctype="Quotation"
		)
		self.assertEqual(details["contact_email"], lead.email)
		self.assertEqual(details["contact_display"], lead.lead_name)
		self.assertTrue(details["currency"])

	def test_the_lead_party_needs_read_permission_on_the_lead(self):
		lead = self.make_lead()
		email = f"nobody-{frappe.generate_hash(length=8)}@example.com"
		frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": "No", "send_welcome_email": 0, "roles": []}
		).insert(ignore_permissions=True)
		frappe.set_user(email)
		with self.assertRaises(frappe.PermissionError):
			lead_quotations.get_party_details(party=lead.name, party_type="CRM Lead", company=COMPANY)

	def test_a_client_cannot_switch_the_lead_permission_check_off(self):
		lead = self.make_lead()
		email = f"nobody-{frappe.generate_hash(length=8)}@example.com"
		frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": "No", "send_welcome_email": 0, "roles": []}
		).insert(ignore_permissions=True)
		frappe.set_user(email)
		for flag in (1, "1", True):
			with self.assertRaises(frappe.PermissionError):
				lead_quotations.get_party_details(
					party=lead.name, party_type="CRM Lead", company=COMPANY, ignore_permissions=flag
				)

	def test_every_other_party_type_goes_to_erpnext_unchanged(self):
		with patch("erpnext.accounts.party.get_party_details", return_value="from erpnext") as erpnext:
			answer = lead_quotations.get_party_details(
				party="Some Customer",
				party_type="Customer",
				company=COMPANY,
				doctype="Quotation",
				currency="EUR",
			)
		self.assertEqual(answer, "from erpnext")
		args = erpnext.call_args.args
		self.assertEqual(
			(args[0], args[2], args[3], args[8], args[7]),
			("Some Customer", "Customer", COMPANY, "Quotation", "EUR"),
		)

	def test_a_missing_party_returns_what_erpnext_returns(self):
		with patch("erpnext.accounts.party.get_party_details", return_value="from erpnext") as erpnext:
			self.assertEqual(
				lead_quotations.get_party_details(party=None, party_type="CRM Lead"), "from erpnext"
			)
		erpnext.assert_called_once()


class TestCarryOnConversion(LeadQuotationsCase):
	def convert(self, lead, **kwargs):
		return convert_to_deal(lead=lead.name, **kwargs)

	def test_a_lead_without_quotations_converts_as_before(self):
		lead = self.make_lead()
		deal = self.convert(lead)
		self.assertTrue(frappe.db.exists(DEAL, deal))
		self.assertFalse(frappe.db.get_value(DEAL, deal, "accepted_quotation"))
		self.assertEqual(lead_quotations.get_record_quotations(DEAL, deal), [])

	def test_the_quotations_follow_the_lead_and_nothing_is_accepted_when_it_is_ambiguous(self):
		lead = self.make_lead()
		one = self.make_quotation(lead, submit=True)
		two = self.make_quotation(lead, submit=True)
		deal = self.convert(lead)
		self.assertEqual(frappe.db.get_value("Quotation", one.name, "crm_deal"), deal)
		self.assertEqual(frappe.db.get_value("Quotation", two.name, "crm_deal"), deal)
		self.assertFalse(frappe.db.get_value(DEAL, deal, "accepted_quotation"))
		rows = self.listed(DEAL, deal)
		self.assertEqual(set(rows), {one.name, two.name})
		self.assertFalse(any(row["accepted"] or row["from_lead"] for row in rows.values()))

	def test_the_only_live_submitted_quotation_becomes_the_accepted_one_with_a_price_snapshot(self):
		lead = self.make_lead()
		draft = self.make_quotation(lead)
		cancelled = self.make_quotation(lead, submit=True)
		cancelled.cancel()
		live = self.make_quotation(lead, submit=True, variant="Chosen")
		deal = self.convert(lead)
		values = frappe.db.get_value(
			DEAL,
			deal,
			["accepted_quotation", "accepted_quotation_total", "accepted_quotation_currency"],
			as_dict=True,
		)
		self.assertEqual(values.accepted_quotation, live.name)
		self.assertEqual(values.accepted_quotation_total, live.grand_total)
		self.assertEqual(values.accepted_quotation_currency, "USD")
		rows = self.listed(DEAL, deal)
		self.assertEqual(set(rows), {draft.name, cancelled.name, live.name})
		self.assertTrue(rows[live.name]["accepted"])
		self.assertFalse(rows[draft.name]["accepted"])
		self.assertEqual(rows[cancelled.name]["docstatus"], 2)
		# the lead's own tab shows the same one as accepted
		self.assertTrue(self.listed(LEAD, lead.name)[live.name]["accepted"])

	def test_the_user_can_choose_the_accepted_quotation(self):
		lead = self.make_lead()
		self.make_quotation(lead, submit=True)
		chosen = self.make_quotation(lead, submit=True)
		deal = self.convert(lead, deal={"accepted_quotation": chosen.name})
		self.assertEqual(frappe.db.get_value(DEAL, deal, "accepted_quotation"), chosen.name)

	def test_a_wrong_choice_stops_the_conversion_before_anything_is_created(self):
		lead = self.make_lead()
		other_lead = self.make_lead()
		own = self.make_quotation(lead, submit=True)
		foreign = self.make_quotation(other_lead, submit=True)
		cancelled = self.make_quotation(lead, submit=True)
		cancelled.cancel()
		draft = self.make_quotation(lead)
		lost = self.make_quotation(lead, submit=True)
		frappe.db.set_value("Quotation", lost.name, "status", "Lost")
		for bad in (foreign.name, cancelled.name, draft.name, lost.name, "NO-SUCH-QUOTATION"):
			with self.assertRaises(frappe.ValidationError):
				self.convert(lead, deal={"accepted_quotation": bad})
		self.assertFalse(frappe.db.exists(DEAL, {"lead": lead.name}))
		self.assertFalse(frappe.db.get_value("Quotation", own.name, "crm_deal"))
		self.assertFalse(frappe.db.get_value("Quotation", foreign.name, "crm_deal"))

	def test_a_failed_carry_over_never_blocks_the_conversion_and_is_reported(self):
		lead = self.make_lead()
		quotation = self.make_quotation(lead, submit=True)
		with (
			patch.object(lead_quotations, "_record_accepted", side_effect=RuntimeError("snapshot broke")),
			patch("frappe.msgprint") as shown,
			patch("frappe.log_error") as logged,
		):
			deal = self.convert(lead)
		self.assertTrue(frappe.db.exists(DEAL, deal))
		self.assertTrue(frappe.db.get_value(LEAD, lead.name, "converted"))
		# all or nothing: no quotation was tagged, none accepted
		self.assertFalse(frappe.db.get_value("Quotation", quotation.name, "crm_deal"))
		self.assertFalse(frappe.db.get_value(DEAL, deal, "accepted_quotation"))
		self.assertIn(lead.name, logged.call_args.args[1])
		self.assertIn("could not be carried over", logged.call_args.args[1])
		self.assertTrue(
			frappe.db.exists(
				"Comment",
				{"reference_doctype": DEAL, "reference_name": deal, "content": ["like", "%snapshot broke%"]},
			)
		)
		self.assertIn("snapshot broke", shown.call_args.args[0])
		# the deal tab falls back to the lead's quotations
		rows = self.listed(DEAL, deal)
		self.assertTrue(rows[quotation.name]["from_lead"])

	def name_recipient(self, parentfield, doctype, column, value):
		frappe.get_doc(
			{
				"doctype": doctype,
				"parent": SETTINGS,
				"parenttype": SETTINGS,
				"parentfield": parentfield,
				column: value,
			}
		).insert(ignore_permissions=True)

	def convert_with_failing_carry(self, lead):
		with (
			patch.object(lead_quotations, "_record_accepted", side_effect=RuntimeError("snapshot broke")),
			patch("frappe.msgprint"),
			patch("frappe.log_error") as logged,
			patch.object(lead_quotations, "enqueue_create_notification") as notified,
		):
			deal = self.convert(lead)
		return deal, logged, notified

	def test_nobody_is_told_about_a_failed_carry_over_unless_the_settings_name_them(self):
		self.assertEqual(lead_quotations.carry_failure_recipients(), [])
		lead = self.make_lead()
		self.make_quotation(lead, submit=True)
		deal, _logged, notified = self.convert_with_failing_carry(lead)
		self.assertTrue(frappe.db.exists(DEAL, deal))
		notified.assert_not_called()

	def test_the_named_users_and_the_users_of_the_named_roles_are_told_with_the_reason(self):
		named = self.make_user([])
		by_role = self.make_user(["Sales Manager"])
		self.name_recipient("quotation_carry_notify_users", "CRM Quotation Notify User", "user", named)
		self.name_recipient(
			"quotation_carry_notify_roles", "CRM Quotation Notify Role", "role", "Sales Manager"
		)
		# a disabled user is never told
		disabled = self.make_user(["Sales Manager"])
		frappe.db.set_value("User", disabled, "enabled", 0)
		recipients = lead_quotations.carry_failure_recipients()
		self.assertIn(named, recipients)
		self.assertIn(by_role, recipients)
		self.assertNotIn(disabled, recipients)

		lead = self.make_lead()
		self.make_quotation(lead, submit=True)
		deal, _logged, notified = self.convert_with_failing_carry(lead)
		self.assertTrue(frappe.db.exists(DEAL, deal), "the conversion still finishes")
		told = {user for call in notified.call_args_list for user in call.args[0]}
		self.assertIn(named, told)
		self.assertIn(by_role, told)
		message = notified.call_args.args[1]
		self.assertEqual((message["document_type"], message["document_name"]), (DEAL, deal))
		self.assertIn(lead.name, message["subject"])
		self.assertIn("snapshot broke", message["email_content"])

	def test_a_notification_that_breaks_never_breaks_the_conversion(self):
		self.name_recipient(
			"quotation_carry_notify_users", "CRM Quotation Notify User", "user", self.make_user([])
		)
		lead = self.make_lead()
		self.make_quotation(lead, submit=True)
		with (
			patch.object(lead_quotations, "_record_accepted", side_effect=RuntimeError("snapshot broke")),
			patch("frappe.msgprint"),
			patch("frappe.log_error") as logged,
			patch.object(
				lead_quotations, "enqueue_create_notification", side_effect=RuntimeError("queue down")
			),
		):
			deal = self.convert(lead)
		self.assertTrue(frappe.db.exists(DEAL, deal))
		titles = [call.args[1] for call in logged.call_args_list]
		self.assertIn("Could not notify about the quotation carry-over failure", titles)

	def test_a_successful_carry_over_tells_nobody(self):
		self.name_recipient(
			"quotation_carry_notify_users", "CRM Quotation Notify User", "user", self.make_user([])
		)
		lead = self.make_lead()
		self.make_quotation(lead, submit=True)
		with patch.object(lead_quotations, "enqueue_create_notification") as notified:
			self.convert(lead)
		notified.assert_not_called()

	def test_a_quotation_of_another_deal_stays_where_it_is(self):
		lead = self.make_lead()
		first = self.make_quotation(lead, submit=True)
		deal_one = self.convert(lead)
		later = self.make_quotation(lead, submit=True)
		with self.assertRaises(frappe.ValidationError):
			self.convert(lead)  # a second deal only on request
		deal_two = self.convert(lead, if_converted="Create")
		self.assertNotEqual(deal_two, deal_one)
		self.assertEqual(frappe.db.get_value("Quotation", first.name, "crm_deal"), deal_one)
		self.assertEqual(frappe.db.get_value("Quotation", later.name, "crm_deal"), deal_two)

	def test_with_quotations_on_deals_only_the_conversion_leaves_them_alone(self):
		self.set_scope("Deal")
		lead = self.make_lead()
		quotation = self.make_quotation(lead, submit=True)
		deal = self.convert(lead)
		self.assertFalse(frappe.db.get_value("Quotation", quotation.name, "crm_deal"))
		self.assertFalse(frappe.db.get_value(DEAL, deal, "accepted_quotation"))

	def test_an_accepted_quotation_cannot_be_chosen_while_leads_are_not_quoted(self):
		self.set_scope("Deal")
		lead = self.make_lead()
		with self.assertRaises(frappe.ValidationError):
			self.convert(lead, deal={"accepted_quotation": "SAL-QTN-1"})

	def test_the_accepted_quotation_is_protected_from_deletion_and_may_still_be_cancelled(self):
		lead = self.make_lead()
		quotation = self.make_quotation(lead, submit=True)
		deal = self.convert(lead)
		self.assertEqual(frappe.db.get_value(DEAL, deal, "accepted_quotation"), quotation.name)
		quotation.reload()
		quotation.cancel()
		with self.assertRaises(frappe.LinkExistsError):
			frappe.delete_doc("Quotation", quotation.name)

	def test_a_lead_with_quotations_cannot_be_deleted(self):
		lead = self.make_lead()
		self.make_quotation(lead)
		with self.assertRaises(frappe.LinkExistsError):
			frappe.delete_doc(LEAD, lead.name)

	def test_the_sales_order_path_finds_the_deal_of_a_carried_quotation(self):
		from crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings import get_deal_from_sales_order

		lead = self.make_lead()
		quotation = self.make_quotation(lead, submit=True)
		deal = self.convert(lead)
		order = SimpleNamespace(items=[frappe._dict(prevdoc_docname=quotation.name)])
		self.assertEqual(get_deal_from_sales_order(order), deal)

	def test_the_deal_tab_hides_what_the_user_may_not_read(self):
		lead = self.make_lead()
		self.make_quotation(lead, submit=True)
		deal = self.convert(lead)
		email = f"nobody-{frappe.generate_hash(length=8)}@example.com"
		frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": "No", "send_welcome_email": 0, "roles": []}
		).insert(ignore_permissions=True)
		frappe.set_user(email)
		with self.assertRaises(frappe.PermissionError):
			lead_quotations.get_record_quotations(DEAL, deal)
