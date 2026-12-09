"""Isolated checks (stdlib unittest, no bench): the crm_settings_pages hook collector."""

import importlib.util
import re
import sys
import types
import unittest
from pathlib import Path


def load(attrs: dict, writable=("FCRM Settings",)):
	"""Load settings_pages.py with a stub ``frappe`` whose get_attr resolves from ``attrs`` and whose
	has_permission(doctype, "write") is true for the doctypes in ``writable`` (the "manager" by default).
	A doctype named "ZZ Broken" raises, as a missing doctype does."""
	frappe = types.ModuleType("frappe")
	frappe.logged = []

	def has_permission(doctype, ptype="read", **kwargs):
		if doctype == "ZZ Broken":
			raise LookupError("DocType ZZ Broken not found")
		return ptype == "write" and doctype in writable

	frappe.has_permission = has_permission

	def get_attr(path):
		value = attrs[path]
		if isinstance(value, Exception):
			raise value
		return value

	frappe.get_attr = get_attr
	frappe.log_error = lambda *a, **k: frappe.logged.append(k.get("title") or (a[0] if a else None))
	path = Path(__file__).resolve().parents[1] / "utils" / "settings_pages.py"
	saved = sys.modules.get("frappe")
	sys.modules["frappe"] = frappe
	try:
		spec = importlib.util.spec_from_file_location("settings_pages_under_test", path)
		module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(module)
	finally:
		if saved is None:
			sys.modules.pop("frappe", None)
		else:
			sys.modules["frappe"] = saved
	return module, frappe


def page(**overrides):
	descriptor = {
		"key": "status-checks",
		"label": "Ellenőrzések",
		"icon": "lucide-list-checks",
		"group": "automation",
		"bundle_url": "/assets/platform_customize/crm_pages/status_checks.js",
	}
	descriptor.update(overrides)
	return descriptor


MANAGER = ["Sales Manager", "All"]


class CollectSettingsPagesTest(unittest.TestCase):
	def test_no_hooks_gives_no_pages(self):
		module, frappe = load({})
		self.assertEqual(module.collect_settings_pages([], MANAGER), [])
		self.assertEqual(module.collect_settings_pages(None, MANAGER), [])
		self.assertEqual(frappe.logged, [])

	def test_valid_page_is_normalised(self):
		module, frappe = load({"a": lambda: [page(css_url="/assets/x.css")]})
		result = module.collect_settings_pages(["a"], MANAGER)
		self.assertEqual(
			result,
			[
				{
					"key": "status-checks",
					"label": "Ellenőrzések",
					"icon": "list-checks",
					"group": "automation",
					"bundle_url": "/assets/platform_customize/crm_pages/status_checks.js",
					"contract": 1,
					"css_url": "/assets/x.css",
				}
			],
		)
		self.assertEqual(frappe.logged, [])

	def test_a_single_dict_is_accepted(self):
		module, _ = load({"a": lambda: page()})
		self.assertEqual(len(module.collect_settings_pages(["a"], MANAGER)), 1)

	def test_defaults_for_icon_and_group(self):
		module, _ = load({"a": lambda: [page(icon="Bad Icon!", group="nope")]})
		result = module.collect_settings_pages(["a"], MANAGER)
		self.assertEqual((result[0]["icon"], result[0]["group"]), ("puzzle", "customization"))

	def test_invalid_descriptors_are_logged_and_the_rest_stays(self):
		bad = [
			page(key="has space"),
			page(key=""),
			page(key=5),
			page(key="a", label=""),
			page(key="b", bundle_url="http://insecure.example/x.js"),
			page(key="c", bundle_url="//evil.example/x.js"),
			page(key="d", bundle_url='/x.js"onload="alert(1)'),
			page(key="e", contract=0),
			page(key="f", contract=True),
			page(key="g", roles="Sales Manager"),
			"not a dict",
		]
		module, frappe = load({"a": lambda: [*bad, page(key="ok")]})
		result = module.collect_settings_pages(["a"], MANAGER)
		self.assertEqual([p["key"] for p in result], ["ok"])
		self.assertEqual(len(frappe.logged), len(bad))

	def test_bad_css_url_only_drops_the_stylesheet(self):
		module, _ = load({"a": lambda: [page(css_url="javascript:alert(1)")]})
		result = module.collect_settings_pages(["a"], MANAGER)
		self.assertEqual(len(result), 1)
		self.assertNotIn("css_url", result[0])

	def test_first_duplicate_key_wins(self):
		module, frappe = load(
			{
				"a": lambda: [page(label="First")],
				"b": lambda: [page(label="Second")],
			}
		)
		result = module.collect_settings_pages(["a", "b"], MANAGER)
		self.assertEqual([p["label"] for p in result], ["First"])
		self.assertEqual(len(frappe.logged), 1)

	def test_without_roles_and_doctype_the_page_is_for_the_settings_managers(self):
		module, _ = load({"a": lambda: [page()]})
		self.assertEqual(len(module.collect_settings_pages(["a"], ["All"])), 1)
		nobody, _ = load({"a": lambda: [page()]}, writable=())
		self.assertEqual(nobody.collect_settings_pages(["a"], ["Sales Manager", "System Manager"]), [])

	def test_a_doctype_makes_the_page_for_whoever_may_write_it(self):
		descriptor = page(doctype="CRM Lead Status")
		may, _ = load({"a": lambda: [descriptor]}, writable=("CRM Lead Status",))
		self.assertEqual(len(may.collect_settings_pages(["a"], [])), 1)
		may_not, _ = load({"a": lambda: [descriptor]}, writable=("FCRM Settings",))
		self.assertEqual(may_not.collect_settings_pages(["a"], ["System Manager"]), [])

	def test_a_missing_doctype_hides_the_page_without_breaking_the_boot(self):
		module, _ = load({"a": lambda: [page(doctype="ZZ Broken"), page(key="other")]})
		self.assertEqual([p["key"] for p in module.collect_settings_pages(["a"], [])], ["other"])

	def test_explicit_roles_replace_the_default(self):
		module, _ = load({"a": lambda: [page(roles=["Sales User"])]})
		self.assertEqual(len(module.collect_settings_pages(["a"], ["Sales User"])), 1)
		self.assertEqual(module.collect_settings_pages(["a"], ["Sales Manager"]), [])

	def test_a_wrong_doctype_value_is_ignored_with_a_log(self):
		module, frappe = load({"a": lambda: [page(doctype=5), page(key="ok")]})
		self.assertEqual([p["key"] for p in module.collect_settings_pages(["a"], [])], ["ok"])
		self.assertEqual(len(frappe.logged), 1)

	def test_roles_never_leave_the_server(self):
		module, _ = load({"a": lambda: [page(roles=["Sales User"])]})
		self.assertNotIn("roles", module.collect_settings_pages(["a"], ["Sales User"])[0])

	def test_raising_hook_is_logged_and_skipped(self):
		def boom():
			raise RuntimeError("broken")

		module, frappe = load({"bad": boom, "good": lambda: [page()]})
		self.assertEqual(len(module.collect_settings_pages(["bad", "good"], MANAGER)), 1)
		self.assertEqual(frappe.logged, ["CRM settings pages failed: bad"])

	def test_unresolvable_path_and_wrong_result_type_are_skipped(self):
		module, frappe = load(
			{"missing": ImportError("no module"), "str": lambda: "nope", "good": lambda: [page()]}
		)
		result = module.collect_settings_pages(["missing", "str", "good"], MANAGER)
		self.assertEqual(len(result), 1)
		self.assertEqual(len(frappe.logged), 2)

	def test_failing_log_error_does_not_propagate(self):
		module, frappe = load({"bad": RuntimeError("x")})

		def broken_log(*a, **k):
			raise OSError("no log dir")

		frappe.log_error = broken_log
		self.assertEqual(module.collect_settings_pages(["bad"], MANAGER), [])


class SettingsAccessTest(unittest.TestCase):
	def test_a_user_without_write_rights_keeps_only_the_personal_pages(self):
		module, _ = load({}, writable=())
		access = module.collect_settings_access()
		self.assertEqual({key for key, ok in access.items() if ok}, set(module.PERSONAL_PAGES))

	def test_the_settings_manager_opens_the_pages_that_have_no_doctype_of_their_own(self):
		module, _ = load({}, writable=("FCRM Settings",))
		access = module.collect_settings_access()
		for key in ("General", "Brand", "Accounts", "Templates", "Assignment Rules", "Home Actions"):
			self.assertTrue(access[key], key)
		self.assertFalse(access["Statuses"])
		self.assertFalse(access["Users"])

	def test_the_statuses_page_follows_the_write_right_of_either_status_doctype(self):
		for doctype in ("CRM Lead Status", "CRM Deal Status"):
			module, _ = load({}, writable=(doctype,))
			self.assertTrue(module.collect_settings_access()["Statuses"], doctype)

	def test_the_defaults_page_follows_the_write_right_of_system_settings(self):
		# the page edits System Settings: a settings manager without that right must not get a blank page
		module, _ = load({}, writable=("FCRM Settings",))
		self.assertFalse(module.collect_settings_access()["Defaults"])
		module, _ = load({}, writable=("System Settings",))
		self.assertTrue(module.collect_settings_access()["Defaults"])

	def test_each_page_with_its_own_doctype_follows_it(self):
		for key, doctypes in load({})[0].BUILT_IN_PAGE_DOCTYPES.items():
			module, _ = load({}, writable=doctypes[:1])
			self.assertTrue(module.collect_settings_access()[key], key)

	def test_a_doctype_that_cannot_be_checked_counts_as_no_and_is_logged(self):
		module, frappe = load({}, writable=())
		module.BUILT_IN_PAGE_DOCTYPES["Statuses"] = ("ZZ Broken",)
		self.assertFalse(module.collect_settings_access()["Statuses"])
		self.assertTrue(frappe.logged)

	def test_every_page_of_the_dialog_is_known_to_the_server_and_the_browser(self):
		# Settings.vue lists the built-in pages by key; a page the server does not know would
		# silently fall back to the role check, so the two lists must stay in step
		root = Path(__file__).resolve().parents[2] / "frontend" / "src"
		dialog = (root / "components" / "Settings" / "Settings.vue").read_text()
		keys = re.findall(r"^\s+key: '([^']+)',", dialog, flags=re.M)
		module, _ = load({})
		self.assertEqual(sorted(keys), sorted(module.BUILT_IN_PAGES))
		browser = (root / "extensions" / "settingsAccess.js").read_text()
		personal = re.search(r"PERSONAL_SETTINGS_PAGES = \[([^\]]*)\]", browser).group(1)
		self.assertEqual(re.findall(r"'([^']+)'", personal), list(module.PERSONAL_PAGES))


if __name__ == "__main__":
	unittest.main()
