"""Isolated checks (stdlib unittest, no bench): the crm_settings_pages hook collector."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path


def load(attrs: dict):
	"""Load settings_pages.py with a stub ``frappe`` whose get_attr resolves from ``attrs``."""
	frappe = types.ModuleType("frappe")
	frappe.logged = []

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

	def test_default_roles_are_managers(self):
		module, _ = load({"a": lambda: [page()]})
		self.assertEqual(len(module.collect_settings_pages(["a"], ["Sales Manager"])), 1)
		self.assertEqual(len(module.collect_settings_pages(["a"], ["System Manager"])), 1)
		self.assertEqual(module.collect_settings_pages(["a"], ["Sales User", "All"]), [])
		self.assertEqual(module.collect_settings_pages(["a"], None), [])

	def test_explicit_roles_replace_the_default(self):
		module, _ = load({"a": lambda: [page(roles=["Sales User"])]})
		self.assertEqual(len(module.collect_settings_pages(["a"], ["Sales User"])), 1)
		self.assertEqual(module.collect_settings_pages(["a"], ["Sales Manager"]), [])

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


if __name__ == "__main__":
	unittest.main()
