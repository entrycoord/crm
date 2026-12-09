"""Header text of a list column: an untouched column follows the field, a renamed one keeps its text.

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_column_labels`). Translation is replaced by
a marker so the tests do not depend on the site language.
"""

from unittest.mock import patch

import frappe

from crm.tests import CRMTestCase
from crm.utils.column_labels import column_label


def marked(text):
	return f"<{text}>"


class TestColumnLabels(CRMTestCase):
	def setUp(self):
		self.meta = frappe.get_meta("CRM Lead")
		self.addCleanup(frappe.db.rollback)

	def label(self, column, default_labels=None):
		with patch("crm.utils.column_labels._", side_effect=marked):
			return column_label(column, default_labels or {}, self.meta)

	def test_a_frozen_label_is_replaced_by_the_default_column_label(self):
		column = {"key": "status", "label": "Állapot"}
		self.assertEqual(self.label(column, {"status": "Status"}), "<Status>")

	def test_without_a_default_column_the_field_label_is_used(self):
		column = {"key": "lead_name", "label": "Stale"}
		self.assertEqual(self.label(column), f"<{self.meta.get_field('lead_name').label}>")

	def test_a_renamed_column_keeps_its_stored_text(self):
		column = {"key": "status", "label": "Fázis", "custom_label": 1}
		self.assertEqual(self.label(column, {"status": "Status"}), "<Fázis>")

	def test_pseudo_and_standard_columns_keep_the_stored_label(self):
		self.assertEqual(self.label({"key": "modified", "label": "Last Modified"}), "<Last Modified>")
		self.assertEqual(self.label({"key": "_assign", "label": "Assigned To"}), "<Assigned To>")

	def test_a_field_the_doctype_no_longer_has_keeps_the_stored_label(self):
		self.assertEqual(self.label({"key": "no_such_field", "label": "Gone"}), "<Gone>")

	def test_a_column_without_a_key_does_not_break(self):
		self.assertEqual(self.label({"label": "Loose"}), "<Loose>")
