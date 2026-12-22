"""Isolated checks (stdlib unittest, no bench): the crm_record_tabs hook collector."""

import importlib
import sys
import types
import unittest
from pathlib import Path

UTILS = Path(__file__).resolve().parents[1] / "utils"


def load(attrs: dict):
	"""Load record_tabs.py (and settings_pages.py, whose regexes it shares) with a stub ``frappe``
	whose get_attr resolves from ``attrs``."""
	frappe = types.ModuleType("frappe")
	frappe.logged = []

	def get_attr(path):
		value = attrs[path]
		if isinstance(value, Exception):
			raise value
		return value

	frappe.get_attr = get_attr
	frappe.log_error = lambda *a, **k: frappe.logged.append(k.get("title") or (a[0] if a else None))
	saved = {name: sys.modules.get(name) for name in ("frappe", "crm", "crm.utils")}
	crm = types.ModuleType("crm")
	crm.__path__ = [str(UTILS.parent)]
	utils = types.ModuleType("crm.utils")
	utils.__path__ = [str(UTILS)]
	sys.modules.update({"frappe": frappe, "crm": crm, "crm.utils": utils})
	for name in ("crm.utils.settings_pages", "crm.utils.record_tabs"):
		sys.modules.pop(name, None)
	try:
		module = importlib.import_module("crm.utils.record_tabs")
	finally:
		for name in ("crm.utils.settings_pages", "crm.utils.record_tabs"):
			sys.modules.pop(name, None)
		for name, value in saved.items():
			if value is None:
				sys.modules.pop(name, None)
			else:
				sys.modules[name] = value
	return module, frappe


def tab(**overrides):
	descriptor = {
		"key": "site-media",
		"label": "Site",
		"icon": "lucide-image",
		"bundle_url": "/assets/my_app/crm_tabs/site_media.js",
	}
	descriptor.update(overrides)
	return descriptor


class CollectRecordTabsTest(unittest.TestCase):
	def test_no_hooks_gives_no_tabs(self):
		module, frappe = load({})
		self.assertEqual(module.collect_record_tabs([], []), [])
		self.assertEqual(module.collect_record_tabs(None, None), [])
		self.assertEqual(frappe.logged, [])

	def test_valid_tab_is_normalised_and_defaults_to_both_doctypes(self):
		module, frappe = load({"a": lambda: [tab(css_url="/assets/x.css", after="data")]})
		self.assertEqual(
			module.collect_record_tabs(["a"], []),
			[
				{
					"key": "site-media",
					"label": "Site",
					"icon": "image",
					"doctypes": ["CRM Lead", "CRM Deal"],
					"bundle_url": "/assets/my_app/crm_tabs/site_media.js",
					"contract": 1,
					"after": "data",
					"css_url": "/assets/x.css",
				}
			],
		)
		self.assertEqual(frappe.logged, [])

	def test_the_contact_page_takes_only_a_tab_that_names_it(self):
		module, frappe = load({"a": lambda: [tab(doctypes=["Contact"])]})
		self.assertEqual(module.collect_record_tabs(["a"], [])[0]["doctypes"], ["Contact"])
		self.assertEqual(frappe.logged, [])

	def test_doctypes_are_limited_to_lead_deal_and_contact_and_must_name_one(self):
		module, frappe = load(
			{
				"a": lambda: [
					tab(doctypes=["CRM Deal", "User"]),
					tab(key="other", doctypes=["User"]),
					tab(key="bad", doctypes="CRM Lead"),
				]
			}
		)
		result = module.collect_record_tabs(["a"], [])
		self.assertEqual([(t["key"], t["doctypes"]) for t in result], [("site-media", ["CRM Deal"])])
		self.assertEqual(len(frappe.logged), 2)

	def test_defaults_for_icon_and_contract(self):
		module, _ = load({"a": lambda: [tab(icon="Bad Icon")]})
		result = module.collect_record_tabs(["a"], [])
		self.assertEqual((result[0]["icon"], result[0]["contract"]), ("puzzle", 1))

	def test_invalid_descriptors_are_logged_and_the_rest_stays(self):
		module, frappe = load(
			{
				"a": lambda: [
					tab(key="bad key"),
					tab(key="a", label=""),
					tab(key="b", bundle_url="javascript:alert(1)"),
					tab(key="c", contract=0),
					tab(key="d", after="bad after"),
					tab(key="e", roles="Sales User"),
					"not a dict",
					tab(key="ok"),
				]
			}
		)
		result = module.collect_record_tabs(["a"], [])
		self.assertEqual([t["key"] for t in result], ["ok"])
		self.assertEqual(len(frappe.logged), 7)

	def test_first_duplicate_key_wins(self):
		module, frappe = load({"a": lambda: [tab(label="First")], "b": lambda: [tab(label="Second")]})
		result = module.collect_record_tabs(["a", "b"], [])
		self.assertEqual([t["label"] for t in result], ["First"])
		self.assertEqual(len(frappe.logged), 1)

	def test_without_roles_everybody_sees_the_tab(self):
		module, _ = load({"a": lambda: [tab()]})
		self.assertEqual(len(module.collect_record_tabs(["a"], ["Sales User"])), 1)
		self.assertEqual(len(module.collect_record_tabs(["a"], None)), 1)

	def test_roles_filter_the_tab_and_never_leave_the_server(self):
		module, _ = load({"a": lambda: [tab(roles=["Sales Manager"])]})
		self.assertEqual(module.collect_record_tabs(["a"], ["Sales User"]), [])
		result = module.collect_record_tabs(["a"], ["Sales Manager"])
		self.assertEqual(len(result), 1)
		self.assertNotIn("roles", result[0])

	def test_raising_hook_is_logged_and_skipped(self):
		def boom():
			raise RuntimeError("broken")

		module, frappe = load({"bad": boom, "good": lambda: [tab()]})
		self.assertEqual(len(module.collect_record_tabs(["bad", "good"], [])), 1)
		self.assertEqual(frappe.logged, ["CRM record tabs failed: bad"])

	def test_unresolvable_path_and_wrong_result_type_are_skipped(self):
		module, frappe = load(
			{"missing": ImportError("no module"), "str": lambda: "nope", "good": lambda: [tab()]}
		)
		self.assertEqual(len(module.collect_record_tabs(["missing", "str", "good"], [])), 1)
		self.assertEqual(len(frappe.logged), 2)

	def test_failing_log_error_does_not_propagate(self):
		module, frappe = load({"bad": RuntimeError("x")})

		def broken_log(*a, **k):
			raise OSError("no log dir")

		frappe.log_error = broken_log
		self.assertEqual(module.collect_record_tabs(["bad"], []), [])


if __name__ == "__main__":
	unittest.main()
