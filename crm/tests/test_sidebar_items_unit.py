"""Isolated checks (stdlib unittest, no bench): the crm_sidebar_items hook collector."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path


def load(attrs: dict):
	"""Load sidebar_items.py with a stub ``frappe`` whose get_attr resolves from ``attrs``."""
	frappe = types.ModuleType("frappe")
	frappe.logged = []
	frappe.get_attr = lambda path: attrs[path]
	frappe.log_error = lambda *a, **k: frappe.logged.append(k.get("title"))
	path = Path(__file__).resolve().parents[1] / "utils" / "sidebar_items.py"
	saved = sys.modules.get("frappe")
	sys.modules["frappe"] = frappe
	try:
		spec = importlib.util.spec_from_file_location("sidebar_items_under_test", path)
		module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(module)
	finally:
		if saved is None:
			del sys.modules["frappe"]
		else:
			sys.modules["frappe"] = saved
	return module, frappe


ITEM = {"key": "calendar", "label": "Calendar", "icon": "lucide-calendar"}


class TestSidebarItems(unittest.TestCase):
	def test_no_hook_gives_no_items(self):
		module, _ = load({})
		self.assertEqual(module.collect_sidebar_items([]), [])

	def test_the_first_of_a_key_stays_and_the_label_is_the_default_tooltip(self):
		module, _ = load({"a": lambda: [ITEM], "b": lambda: [ITEM | {"label": "Second"}]})
		self.assertEqual(module.collect_sidebar_items(["a", "b"]), [ITEM | {"tooltip": "Calendar"}])

	def test_a_broken_hook_is_logged_and_skipped(self):
		module, frappe = load(
			{"bad": lambda: [ITEM | {"key": "a b"}], "none": lambda: None, "good": lambda: [ITEM]}
		)
		items = module.collect_sidebar_items(["bad", "none", "good"])
		self.assertEqual([i["key"] for i in items], ["calendar"])
		self.assertEqual(len(frappe.logged), 2)


if __name__ == "__main__":
	unittest.main()
