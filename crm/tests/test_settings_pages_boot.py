from unittest.mock import patch

import frappe

from crm.tests import CRMTestCase
from crm.utils.settings_pages import BUILT_IN_PAGES, PERSONAL_PAGES, collect_settings_access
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


TAB = {
	"key": "zz-tab",
	"label": "ZZ tab",
	"icon": "lucide-image",
	"doctypes": ["CRM Lead"],
	"bundle_url": "/assets/zz/tab.js",
}


def tab_provider():
	return [TAB, {"key": "bad key", "label": "x", "bundle_url": "/x.js"}]


def failing_provider():
	raise RuntimeError("provider down")


class TestSettingsPagesBoot(CRMTestCase):
	def boot_with(self, providers, manager=None):
		real_get_hooks, real_get_attr = frappe.get_hooks, frappe.get_attr
		table = {"tests.provider": provider, "tests.failing": failing_provider}

		def get_hooks(name=None, *args, **kwargs):
			if name == "crm_settings_pages":
				return providers
			return real_get_hooks(name, *args, **kwargs)

		def get_attr(path):
			return table.get(path) or real_get_attr(path)

		with patch("frappe.get_hooks", get_hooks), patch("frappe.get_attr", get_attr):
			if manager is None:
				return get_boot()
			with patch("crm.utils.settings_pages.may_write", return_value=manager):
				return get_boot()

	def test_without_the_hook_the_boot_has_no_settings_pages_key(self):
		self.assertNotIn("settings_pages", (self.boot_with([]).get("extensions") or {}))

	def test_a_registered_page_reaches_the_boot_and_the_bad_one_is_dropped(self):
		pages = self.boot_with(["tests.provider"], manager=True).extensions["settings_pages"]
		self.assertEqual([page["key"] for page in pages], ["zz-page"])
		self.assertEqual(pages[0]["icon"], "puzzle")
		self.assertNotIn("roles", pages[0])

	def test_a_user_without_the_role_does_not_get_the_page(self):
		boot = self.boot_with(["tests.provider"], manager=False)
		self.assertNotIn("settings_pages", boot.extensions)

	def test_a_failing_provider_does_not_break_the_boot_or_the_other_pages(self):
		errors = frappe.db.count("Error Log")
		boot = self.boot_with(["tests.failing", "tests.provider"], manager=True)
		self.assertEqual([page["key"] for page in boot.extensions["settings_pages"]], ["zz-page"])
		self.assertGreater(frappe.db.count("Error Log"), errors)

	def test_the_boot_tells_which_settings_pages_the_user_may_open(self):
		access = self.boot_with([]).settings_access
		self.assertEqual(set(access), set(BUILT_IN_PAGES))
		self.assertTrue(all(access.values()))  # Administrator

	def test_a_sales_user_with_read_only_rights_gets_only_the_personal_pages(self):
		email = "zz.settings.access@example.com"
		if frappe.db.exists("User", email):
			frappe.delete_doc("User", email, force=True)
		user = frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": "ZZ", "send_welcome_email": 0, "enabled": 1}
		)
		user.append_roles("Sales User")
		user.insert(ignore_permissions=True)
		self.addCleanup(
			lambda: (frappe.set_user("Administrator"), frappe.delete_doc("User", email, force=True))
		)

		frappe.set_user(email)
		access = collect_settings_access()

		self.assertEqual(
			{key for key, ok in access.items() if ok} - {"Statuses", "Telephony"}, set(PERSONAL_PAGES)
		)
		self.assertFalse(access["General"])
		self.assertFalse(access["Accounts"])
		self.assertFalse(access["Users"])


class TestRecordTabsBoot(CRMTestCase):
	def boot_with(self, providers):
		real_get_hooks, real_get_attr = frappe.get_hooks, frappe.get_attr
		table = {"tests.tabs": tab_provider, "tests.failing": failing_provider}

		def get_hooks(name=None, *args, **kwargs):
			if name == "crm_record_tabs":
				return providers
			return real_get_hooks(name, *args, **kwargs)

		def get_attr(path):
			return table.get(path) or real_get_attr(path)

		with patch("frappe.get_hooks", get_hooks), patch("frappe.get_attr", get_attr):
			return get_boot()

	def test_without_the_hook_the_boot_has_no_record_tabs_key(self):
		self.assertNotIn("record_tabs", (self.boot_with([]).get("extensions") or {}))

	def test_a_registered_tab_reaches_the_boot_and_the_bad_one_is_dropped(self):
		tabs = self.boot_with(["tests.tabs"]).extensions["record_tabs"]
		self.assertEqual([tab["key"] for tab in tabs], ["zz-tab"])
		self.assertEqual((tabs[0]["icon"], tabs[0]["doctypes"]), ("image", ["CRM Lead"]))

	def test_a_failing_provider_does_not_break_the_boot_or_the_other_tabs(self):
		errors = frappe.db.count("Error Log")
		boot = self.boot_with(["tests.failing", "tests.tabs"])
		self.assertEqual([tab["key"] for tab in boot.extensions["record_tabs"]], ["zz-tab"])
		self.assertGreater(frappe.db.count("Error Log"), errors)

	def test_settings_pages_and_record_tabs_do_not_disturb_each_other(self):
		real_get_hooks = frappe.get_hooks

		def get_hooks(name=None, *args, **kwargs):
			if name == "crm_record_tabs":
				return ["tests.tabs"]
			if name == "crm_settings_pages":
				return ["tests.provider"]
			return real_get_hooks(name, *args, **kwargs)

		real_get_attr = frappe.get_attr
		table = {"tests.tabs": tab_provider, "tests.provider": provider}
		with (
			patch("frappe.get_hooks", get_hooks),
			patch("frappe.get_attr", lambda path: table.get(path) or real_get_attr(path)),
		):
			extensions = get_boot().extensions
		self.assertEqual([p["key"] for p in extensions["settings_pages"]], ["zz-page"])
		self.assertEqual([t["key"] for t in extensions["record_tabs"]], ["zz-tab"])
