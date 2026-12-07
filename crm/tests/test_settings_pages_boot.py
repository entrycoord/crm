from unittest.mock import patch

import frappe

from crm.tests import CRMTestCase
from crm.www.crm import get_boot

PAGE = {
	"key": "zz-page",
	"label": "ZZ page",
	"icon": "lucide-puzzle",
	"group": "automation",
	"bundle_url": "/assets/zz/page.js",
}


def provider():
	return [PAGE, {"key": "bad key", "label": "x", "bundle_url": "/x.js"}]


def failing_provider():
	raise RuntimeError("provider down")


class TestSettingsPagesBoot(CRMTestCase):
	def boot_with(self, providers, roles=None):
		real_get_hooks, real_get_attr = frappe.get_hooks, frappe.get_attr
		table = {"tests.provider": provider, "tests.failing": failing_provider}

		def get_hooks(name=None, *args, **kwargs):
			if name == "crm_settings_pages":
				return providers
			return real_get_hooks(name, *args, **kwargs)

		def get_attr(path):
			return table.get(path) or real_get_attr(path)

		with patch("frappe.get_hooks", get_hooks), patch("frappe.get_attr", get_attr):
			if roles is None:
				return get_boot()
			with patch("frappe.get_roles", return_value=roles):
				return get_boot()

	def test_without_the_hook_the_boot_has_no_settings_pages_key(self):
		self.assertNotIn("settings_pages", (self.boot_with([]).get("extensions") or {}))

	def test_a_registered_page_reaches_the_boot_and_the_bad_one_is_dropped(self):
		pages = self.boot_with(["tests.provider"], roles=["Sales Manager"]).extensions["settings_pages"]
		self.assertEqual([page["key"] for page in pages], ["zz-page"])
		self.assertEqual(pages[0]["icon"], "puzzle")
		self.assertNotIn("roles", pages[0])

	def test_a_user_without_the_role_does_not_get_the_page(self):
		boot = self.boot_with(["tests.provider"], roles=["Sales User", "All"])
		self.assertNotIn("settings_pages", boot.extensions)

	def test_a_failing_provider_does_not_break_the_boot_or_the_other_pages(self):
		errors = frappe.db.count("Error Log")
		boot = self.boot_with(["tests.failing", "tests.provider"], roles=["Sales Manager"])
		self.assertEqual([page["key"] for page in boot.extensions["settings_pages"]], ["zz-page"])
		self.assertGreater(frappe.db.count("Error Log"), errors)
