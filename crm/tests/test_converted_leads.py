"""FCRM Settings "converted_leads_in_list": does the lead list show converted leads.

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_converted_leads`). Every test rolls back.
"""

from unittest.mock import patch

import frappe

from crm.api.doc import get_quick_filters
from crm.tests import CRMTestCase
from crm.utils.converted_leads import converted_leads_shown
from crm.www.crm import get_boot

SETTINGS = "FCRM Settings"


class TestConvertedLeads(CRMTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.db.rollback)

	def set_value(self, value):
		frappe.db.set_single_value(SETTINGS, "converted_leads_in_list", value)

	def test_the_standard_behaviour_hides_converted_leads(self):
		self.assertEqual(frappe.get_meta(SETTINGS).get_field("converted_leads_in_list").default, "Hide")
		self.set_value("Hide")
		self.assertFalse(converted_leads_shown())
		self.set_value("")
		self.assertFalse(converted_leads_shown())

	def test_show_is_read_from_the_setting(self):
		self.set_value("Show")
		self.assertTrue(converted_leads_shown())

	def test_a_removed_field_or_an_unreadable_setting_means_hide(self):
		self.set_value("Show")
		# frappe is one module object, so both patches act on frappe itself, only while the helper runs
		with (
			patch("frappe.get_meta", side_effect=RuntimeError("meta down")),
			patch("frappe.log_error") as log_error,
		):
			self.assertFalse(converted_leads_shown())
		log_error.assert_called_once()
		meta = frappe.get_meta(SETTINGS)
		with patch.object(type(meta), "has_field", lambda self, fieldname: False):
			self.assertFalse(converted_leads_shown())

	def test_the_page_boot_carries_the_setting(self):
		self.set_value("Show")
		self.assertEqual(get_boot()["converted_leads_in_list"], "Show")
		self.set_value("Hide")
		self.assertEqual(get_boot()["converted_leads_in_list"], "Hide")

	def test_the_converted_quick_filter_is_offered_only_with_show(self):
		names = lambda: [f["fieldname"] for f in get_quick_filters("CRM Lead", cached=False)]  # noqa: E731
		# without a saved list the quick filters are the fields flagged in_standard_filter, "converted" among them
		with patch("crm.api.doc.frappe.db.exists", return_value=None):
			self.set_value("Hide")
			self.assertNotIn("converted", names())
			self.set_value("Show")
			self.assertIn("converted", names())
