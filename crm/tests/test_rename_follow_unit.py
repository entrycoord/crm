"""Isolated checks (stdlib unittest, no bench): the pure JSON helpers of rename_follow.py."""

import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path


def load():
	frappe = types.ModuleType("frappe")
	frappe._ = lambda text: text
	path = Path(__file__).resolve().parents[1] / "utils" / "rename_follow.py"
	saved = sys.modules.get("frappe")
	sys.modules["frappe"] = frappe
	try:
		spec = importlib.util.spec_from_file_location("rename_follow_under_test", path)
		module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(module)
	finally:
		if saved is None:
			sys.modules.pop("frappe", None)
		else:
			sys.modules["frappe"] = saved
	return module


module = load()
FIELDS = {"status"}


def filters(raw, old="Quoted", new="Proposed", fields=FIELDS):
	result = module.rename_in_filters(raw if isinstance(raw, str) else json.dumps(raw), fields, old, new)
	return None if result is None else json.loads(result)


class RenameInFiltersTest(unittest.TestCase):
	def test_plain_value(self):
		self.assertEqual(filters({"status": "Quoted"}), {"status": "Proposed"})

	def test_operator_with_a_value_or_a_list(self):
		self.assertEqual(filters({"status": ["=", "Quoted"]}), {"status": ["=", "Proposed"]})
		self.assertEqual(filters({"status": ["!=", "Quoted"]}), {"status": ["!=", "Proposed"]})
		self.assertEqual(
			filters({"status": ["in", ["Quoted", "Later"]]}), {"status": ["in", ["Proposed", "Later"]]}
		)
		self.assertEqual(filters({"status": ["Quoted", "Later"]}), {"status": ["Proposed", "Later"]})

	def test_like_and_other_operators_are_left_alone(self):
		self.assertIsNone(filters({"status": ["like", "%Quoted%"]}))
		self.assertIsNone(filters({"status": ["is", "set"]}))

	def test_other_fields_and_other_values_are_left_alone(self):
		self.assertIsNone(filters({"email": "Quoted"}))
		self.assertIsNone(filters({"status": "Later"}))
		self.assertIsNone(filters({}))

	def test_a_merge_does_not_leave_duplicates(self):
		self.assertEqual(
			filters({"status": ["in", ["Quoted", "Proposed", "Later"]]}),
			{"status": ["in", ["Proposed", "Later"]]},
		)

	def test_list_form_with_and_without_doctype(self):
		self.assertEqual(
			filters(
				[
					["status", "=", "Quoted"],
					["CRM Lead", "status", "in", ["Quoted"]],
					["email", "=", "Quoted"],
				]
			),
			[
				["status", "=", "Proposed"],
				["CRM Lead", "status", "in", ["Proposed"]],
				["email", "=", "Quoted"],
			],
		)

	def test_empty_and_odd_values(self):
		self.assertIsNone(filters(None))
		self.assertIsNone(filters(""))
		self.assertIsNone(filters({"status": 5}))
		self.assertIsNone(filters([["x"], "y", 3]))

	def test_broken_json_raises_value_error(self):
		with self.assertRaises(ValueError):
			module.rename_in_filters("{not json", FIELDS, "a", "b")
		with self.assertRaises(ValueError):
			module.rename_in_filters('"a string"', FIELDS, "a", "b")


def columns(raw, old="Quoted", new="Proposed"):
	result = module.rename_in_kanban_columns(raw if isinstance(raw, str) else json.dumps(raw), old, new)
	return None if result is None else json.loads(result)


class RenameInKanbanColumnsTest(unittest.TestCase):
	def test_rename_keeps_position_order_and_cards(self):
		self.assertEqual(
			columns([{"name": "A"}, {"name": "Quoted", "order": ["1", "2"], "color": "red"}, {"name": "B"}]),
			[{"name": "A"}, {"name": "Proposed", "order": ["1", "2"], "color": "red"}, {"name": "B"}],
		)

	def test_no_such_column(self):
		self.assertIsNone(columns([{"name": "A"}]))
		self.assertIsNone(columns([]))
		self.assertIsNone(columns(None))

	def test_merge_keeps_the_target_and_appends_the_cards(self):
		self.assertEqual(
			columns(
				[
					{"name": "Quoted", "order": ["1", "2"]},
					{"name": "A"},
					{"name": "Proposed", "order": ["2", "3"]},
				]
			),
			[{"name": "A"}, {"name": "Proposed", "order": ["2", "3", "1"]}],
		)
		self.assertEqual(
			columns([{"name": "Proposed", "order": ["3"]}, {"name": "Quoted", "order": ["1"]}]),
			[{"name": "Proposed", "order": ["3", "1"]}],
		)

	def test_merge_shows_the_column_if_either_was_shown(self):
		self.assertEqual(
			columns([{"name": "Quoted"}, {"name": "Proposed", "delete": True}]),
			[{"name": "Proposed", "delete": False}],
		)
		self.assertEqual(
			columns([{"name": "Quoted", "delete": True}, {"name": "Proposed"}]),
			[{"name": "Proposed"}],
		)

	def test_odd_entries_survive(self):
		self.assertEqual(columns([None, "x", {"name": "Quoted"}]), [None, "x", {"name": "Proposed"}])

	def test_broken_json_raises_value_error(self):
		with self.assertRaises(ValueError):
			module.rename_in_kanban_columns("{nope", "a", "b")
		with self.assertRaises(ValueError):
			module.rename_in_kanban_columns('{"name": "a"}', "a", "b")


class RenameInHomeLayoutTest(unittest.TestCase):
	def test_widget_filters_follow_and_other_widgets_are_left_alone(self):
		layout = [
			{"name": "team_overview", "config": {"doctype": "Deal", "filters": {"status": "Quoted"}}},
			{"name": "tasks", "config": {}},
		]
		result = module.rename_in_home_layout(json.dumps(layout), lambda setting: FIELDS, "Quoted", "Proposed")
		self.assertEqual(json.loads(result)[0]["config"]["filters"], {"status": "Proposed"})
		self.assertEqual(json.loads(result)[1], layout[1])

	def test_nothing_to_follow_and_broken_json(self):
		layout = [{"name": "team_overview", "config": {"filters": {"status": "Later"}}}]
		self.assertIsNone(
			module.rename_in_home_layout(json.dumps(layout), lambda setting: FIELDS, "Quoted", "Proposed")
		)
		with self.assertRaises(ValueError):
			module.rename_in_home_layout('{"a": 1}', lambda setting: FIELDS, "Quoted", "Proposed")


if __name__ == "__main__":
	unittest.main()
