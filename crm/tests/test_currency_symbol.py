"""Money prints like Desk: the Currency's symbol and side (boot `currency_formats`, dashboard cards).

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_currency_symbol`). Every test rolls back.
"""

from unittest.mock import patch

import frappe

from crm.api.dashboard import get_base_currency_affixes
from crm.tests import CRMTestCase
from crm.www.crm import get_currency_formats


class TestCurrencySymbol(CRMTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.db.rollback)
		frappe.db.set_single_value("FCRM Settings", "currency", "HUF")
		frappe.db.set_value("Currency", "HUF", {"enabled": 1, "symbol": "Ft", "symbol_on_right": 0})

	def test_boot_lists_the_enabled_currencies_with_symbol_and_side(self):
		formats = get_currency_formats()
		self.assertEqual(formats["HUF"]["symbol"], "Ft")
		self.assertEqual(formats["HUF"]["symbol_on_right"], 0)

	def test_a_disabled_currency_is_not_listed(self):
		frappe.db.set_value("Currency", "HUF", "enabled", 0)
		self.assertNotIn("HUF", get_currency_formats())

	def test_number_cards_put_the_symbol_and_a_space_before_the_figure(self):
		self.assertEqual(get_base_currency_affixes(), {"prefix": "Ft "})

	def test_symbol_on_right_moves_it_behind_the_figure(self):
		frappe.db.set_value("Currency", "HUF", "symbol_on_right", 1)
		self.assertEqual(get_base_currency_affixes(), {"suffix": " Ft"})

	def test_hidden_symbols_or_a_currency_without_one_leave_the_figure_bare(self):
		frappe.db.set_value("Currency", "HUF", "symbol", "")
		self.assertEqual(get_base_currency_affixes(), {})
		frappe.db.set_value("Currency", "HUF", "symbol", "Ft")
		with patch.object(frappe, "get_system_settings", return_value="Yes"):
			self.assertEqual(get_base_currency_affixes(), {})
