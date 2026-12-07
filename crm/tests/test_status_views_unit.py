"""Isolated checks (stdlib unittest, no bench): the pure kanban reconcile rule of status_views.py."""

import importlib.util
import json
import sys
import types
import unittest
from pathlib import Path


def load():
	frappe = types.ModuleType("frappe")
	crm = types.ModuleType("crm")
	utils = types.ModuleType("crm.utils")
	follow = types.ModuleType("crm.utils.rename_follow")
	follow.iter_status_views = lambda doctype: iter(())
	stubs = {"frappe": frappe, "crm": crm, "crm.utils": utils, "crm.utils.rename_follow": follow}
	saved = {name: sys.modules.get(name) for name in stubs}
	sys.modules.update(stubs)
	try:
		path = Path(__file__).resolve().parents[1] / "utils" / "status_views.py"
		spec = importlib.util.spec_from_file_location("status_views_under_test", path)
		module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(module)
	finally:
		for name, old in saved.items():
			if old is None:
				sys.modules.pop(name, None)
			else:
				sys.modules[name] = old
	return module


module = load()
ORDER = ["A", "B", "C", "D"]


def columns(*items):
	return json.dumps([{"name": item} if isinstance(item, str) else item for item in items])


def names(raw):
	return [column["name"] for column in json.loads(raw)]


class TestReconcileKanbanColumns(unittest.TestCase):
	def reconcile(self, raw, order=ORDER, **kwargs):
		return module.reconcile_kanban_columns(raw, order, **kwargs)

	def test_a_view_in_step_changes_nothing(self):
		self.assertIsNone(self.reconcile(columns("A", "B", "C", "D")))

	def test_a_view_without_saved_columns_is_left_to_the_default(self):
		for raw in (None, "", "null"):
			self.assertIsNone(self.reconcile(raw))

	def test_an_empty_status_list_never_wipes_a_board(self):
		self.assertIsNone(self.reconcile(columns("A", "B"), order=[]))

	def test_new_statuses_become_visible_columns_next_to_their_predecessor(self):
		result = self.reconcile(columns("A", "C"))
		self.assertEqual(names(result), ["A", "B", "C", "D"])
		self.assertNotIn("delete", json.loads(result)[1])

	def test_a_new_first_status_goes_to_the_front(self):
		self.assertEqual(names(self.reconcile(columns("B", "C", "D"))), ["A", "B", "C", "D"])

	def test_a_status_new_after_a_hand_arranged_view_lands_after_its_predecessor(self):
		self.assertEqual(names(self.reconcile(columns("D", "C", "A"))), ["D", "C", "A", "B"])

	def test_columns_of_deleted_statuses_are_dropped(self):
		self.assertEqual(names(self.reconcile(columns("A", "GONE", "B", "C", "D"))), ["A", "B", "C", "D"])

	def test_hidden_columns_and_card_order_survive(self):
		raw = columns({"name": "A", "order": ["L1"]}, {"name": "B", "delete": True}, "C", "D")
		self.assertIsNone(self.reconcile(raw))
		result = json.loads(self.reconcile(columns({"name": "B", "delete": True, "order": ["L2"]}, "A")))
		self.assertEqual([column["name"] for column in result], ["B", "C", "D", "A"])
		self.assertEqual(result[0], {"name": "B", "delete": True, "order": ["L2"]})

	def test_a_view_nobody_arranged_follows_the_new_order(self):
		previous = ["A", "B", "C", "D"]
		new = ["C", "A", "B", "D"]
		result = self.reconcile(
			columns({"name": "A", "order": ["L1"]}, "B", {"name": "C", "delete": True}, "D"),
			order=new,
			previous_order=previous,
		)
		self.assertEqual(names(result), new)
		self.assertEqual(json.loads(result)[1], {"name": "A", "order": ["L1"]})
		self.assertTrue(json.loads(result)[0]["delete"])

	def test_a_hand_arranged_view_keeps_its_order_when_the_list_is_reordered(self):
		raw = columns("B", "A", "C", "D")
		self.assertIsNone(self.reconcile(raw, order=["C", "A", "B", "D"], previous_order=ORDER))

	def test_a_view_that_misses_a_status_still_follows_when_the_rest_is_in_the_old_order(self):
		result = self.reconcile(columns("A", "C"), order=["C", "A", "B", "D"], previous_order=ORDER)
		self.assertEqual(names(result)[:2], ["C", "A"])

	def test_the_hooks_do_only_their_own_part(self):
		raw = columns("A", "GONE", "C")
		# insert of B: only B is added (after A), the dead column and the other gaps stay
		self.assertEqual(names(self.reconcile(raw, add={"B"}, drop=set())), ["A", "B", "GONE", "C"])
		# delete of GONE: only GONE leaves, nothing is added
		self.assertEqual(names(self.reconcile(raw, add=set(), drop={"GONE"})), ["A", "C"])
		# reorder: neither
		self.assertIsNone(self.reconcile(raw, add=set(), drop=set()))

	def test_running_it_twice_changes_nothing(self):
		first = self.reconcile(columns("D", "GONE", "A"), order=["A", "B", "C", "D"], previous_order=ORDER)
		self.assertIsNone(self.reconcile(first, order=["A", "B", "C", "D"], previous_order=ORDER))

	def test_entries_that_are_not_named_columns_are_never_guessed_at(self):
		raw = json.dumps([{"name": "A"}, "junk", {"label": "no name"}, {"name": "C"}])
		result = json.loads(self.reconcile(raw))
		self.assertIn("junk", result)
		self.assertIn({"label": "no name"}, result)

	def test_json_that_is_not_a_column_list_is_refused(self):
		for raw in ('{"name": "A"}', '"text"', "5"):
			with self.assertRaises(ValueError):
				self.reconcile(raw)
		with self.assertRaises(ValueError):
			self.reconcile("{not json")


if __name__ == "__main__":
	unittest.main()
