"""Title chain of Lead and Deal records: title_field, then search_fields, then the generic defaults.

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_record_title`). Every test rolls back.
"""

from unittest.mock import patch

import frappe

from crm.tests import CRMTestCase
from crm.utils.record_title import get_title_fields, with_title_fields


class TestRecordTitle(CRMTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.db.rollback)

	def test_deal_chain_starts_with_the_title_field_and_ends_with_the_defaults(self):
		chain = get_title_fields("CRM Deal")
		self.assertEqual(chain[0], ["organization"])
		self.assertIn(["lead_name"], chain)
		self.assertIn(["first_name", "last_name"], chain)

	def test_search_fields_of_the_doctype_come_before_the_defaults(self):
		meta = frappe.get_meta("CRM Deal")
		with patch.object(meta, "search_fields", "email, lead_name"):
			chain = get_title_fields("CRM Deal")
		self.assertEqual(chain[:3], [["organization"], ["email"], ["lead_name"]])
		self.assertEqual(len(chain), len({tuple(group) for group in chain}))

	def test_a_field_the_doctype_no_longer_has_drops_out(self):
		meta = frappe.get_meta("CRM Deal")
		with patch.object(meta, "search_fields", "no_such_field"):
			chain = get_title_fields("CRM Deal")
		self.assertNotIn(["no_such_field"], chain)

	def test_other_doctypes_are_left_alone(self):
		self.assertEqual(with_title_fields("CRM Task", ["name"]), ["name"])

	def test_list_fields_gain_the_chain_fields_without_changing_the_rows_the_view_saved(self):
		rows = ["name", "organization"]
		fields = with_title_fields("CRM Deal", rows)
		self.assertEqual(rows, ["name", "organization"])
		self.assertEqual(fields[:2], rows)
		self.assertIn("lead_name", fields)
		self.assertEqual(len(fields), len(set(fields)))
