import json
from unittest.mock import patch

import frappe

from crm.api import status_settings as api
from crm.api.doc import get_data
from crm.fcrm.doctype.crm_view_settings.crm_view_settings import fetch_and_update_kanban_columns
from crm.tests import CRMTestCase
from crm.utils import status_views
from crm.utils.settings_pages import collect_settings_access

DOCTYPE = "CRM Lead Status"
DEAL_DOCTYPE = "CRM Deal Status"
A, B, C = "ZZ Set A", "ZZ Set B", "ZZ Set C"
MARKER = "ZZ Set view"
MANAGER = "zz.status.manager@example.com"
SALES_USER = "zz.status.user@example.com"


def kanban(*names):
	return json.dumps([{"name": name} if isinstance(name, str) else name for name in names])


class TestStatusSettings(CRMTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.make_user(MANAGER, ["Sales Manager"])
		cls.make_user(SALES_USER, ["Sales User"])

	@classmethod
	def tearDownClass(cls):
		frappe.set_user("Administrator")
		for email in (MANAGER, SALES_USER):
			if frappe.db.exists("User", email):
				frappe.delete_doc("User", email, force=True)
		super().tearDownClass()

	@staticmethod
	def make_user(email, roles):
		if frappe.db.exists("User", email):
			frappe.delete_doc("User", email, force=True)
		user = frappe.get_doc(
			{"doctype": "User", "email": email, "first_name": "ZZ", "send_welcome_email": 0, "enabled": 1}
		)
		user.append_roles(*roles)
		user.insert(ignore_permissions=True)

	def setUp(self):
		frappe.set_user("Administrator")
		self.positions = {
			row.name: row.position for row in frappe.get_all(DOCTYPE, fields=["name", "position"])
		}
		self.cleanup()
		self.addCleanup(self.cleanup)

	def cleanup(self):
		frappe.set_user("Administrator")
		frappe.db.delete("CRM View Settings", {"label": ["like", f"{MARKER}%"]})
		frappe.db.delete("CRM Lead", {"first_name": "ZZ Set lead"})
		frappe.db.delete("Translation", {"source_text": ["in", [A, B, C]]})
		for name in (A, B, C):
			if frappe.db.exists(DOCTYPE, name):
				frappe.delete_doc(DOCTYPE, name, force=True)
		for name, position in getattr(self, "positions", {}).items():
			if frappe.db.exists(DOCTYPE, name):
				frappe.db.set_value(DOCTYPE, name, "position", position, update_modified=False)

	# --- helpers -----------------------------------------------------------------------------

	def view(self, suffix, *columns, **values):
		doc = frappe.get_doc(
			{
				"doctype": "CRM View Settings",
				"label": f"{MARKER} {suffix}",
				"dt": "CRM Lead",
				"type": "kanban",
				"column_field": "status",
				"user": "Administrator",
				"kanban_columns": kanban(*columns),
				**values,
			}
		)
		doc.insert(ignore_permissions=True)
		return doc.name

	def columns(self, view):
		raw = frappe.db.get_value("CRM View Settings", view, "kanban_columns")
		return [column["name"] for column in json.loads(raw)]

	def lead(self, status):
		doc = frappe.get_doc({"doctype": "CRM Lead", "first_name": "ZZ Set lead", "status": status})
		doc.flags.ignore_mandatory = True
		doc.flags.ignore_validate = True
		doc.insert(ignore_permissions=True)
		return doc.name

	def as_user(self, email):
		frappe.set_user(email)

	def names(self):
		return status_views.status_order(DOCTYPE)

	# --- reading -----------------------------------------------------------------------------

	def test_a_manager_reads_the_list_in_position_order_with_usage_and_rights(self):
		first = api.create_status(DOCTYPE, A)
		self.lead(first)
		self.as_user(MANAGER)

		result = api.get_statuses(DOCTYPE)

		self.assertEqual([row["name"] for row in result["statuses"]], self.names())
		self.assertEqual(result["statuses"][-1]["name"], A)
		self.assertEqual(result["statuses"][-1]["used"], 1)
		self.assertIn("green", result["colors"])
		self.assertEqual(result["types"], ["Open", "Ongoing", "On Hold", "Won", "Lost"])
		self.assertEqual(result["can"], {"create": True, "write": True, "delete": True})
		self.assertFalse(result["has_probability"])
		self.assertTrue(api.get_statuses(DEAL_DOCTYPE)["has_probability"])

	def test_a_sales_user_reads_the_list_but_gets_no_usage_and_no_rights(self):
		self.read_only_for_sales_user()
		self.as_user(SALES_USER)

		result = api.get_statuses(DOCTYPE)

		self.assertTrue(result["statuses"])
		self.assertTrue(all(row["used"] is None for row in result["statuses"]))
		self.assertEqual(result["can"], {"create": False, "write": False, "delete": False})

	def test_a_failing_usage_count_still_returns_the_list(self):
		with patch.dict(
			api.STATUS_KINDS, {DOCTYPE: {**api.STATUS_KINDS[DOCTYPE], "record_field": "zz_gone"}}
		):
			result = api.get_statuses(DOCTYPE)
		self.assertTrue(result["statuses"])
		self.assertTrue(all(row["used"] == 0 for row in result["statuses"]))

	def test_only_the_lead_and_deal_statuses_are_handled(self):
		with self.assertRaises(frappe.ValidationError):
			api.get_statuses("CRM Communication Status")
		with self.assertRaises(frappe.ValidationError):
			api.get_statuses("User")

	# --- who may change ----------------------------------------------------------------------

	def set_docperms(self, doctype, rights):
		"""Make `rights` ({role: (read, write, create, delete)}) the Custom DocPerm of the doctype for
		this test (what the client data does on a real site) and put back what was there before."""
		frappe.set_user("Administrator")
		before = frappe.get_all("Custom DocPerm", filters={"parent": doctype}, fields=["*"])

		def replace(rows):
			frappe.db.delete("Custom DocPerm", {"parent": doctype})
			for row in rows:
				frappe.get_doc(
					{
						"doctype": "Custom DocPerm",
						"parent": doctype,
						"parenttype": "DocType",
						"parentfield": "permissions",
						"permlevel": 0,
						**row,
					}
				).insert(ignore_permissions=True)
			frappe.clear_cache(doctype=doctype)
			frappe.local.role_permissions = {}

		def put_back():
			frappe.set_user("Administrator")
			frappe.db.delete("Custom DocPerm", {"parent": doctype})
			for row in before:
				row = dict(row)
				frappe.db.sql(
					"insert into `tabCustom DocPerm` (%s) values (%s)"
					% (", ".join(f"`{k}`" for k in row), ", ".join(["%s"] * len(row))),
					tuple(row.values()),
				)
			frappe.clear_cache(doctype=doctype)
			frappe.local.role_permissions = {}

		replace(
			[
				{"role": role, "read": r, "write": w, "create": c, "delete": d}
				for role, (r, w, c, d) in rights.items()
			]
		)
		self.addCleanup(put_back)

	def read_only_for_sales_user(self, doctype=DOCTYPE):
		self.set_docperms(
			doctype,
			{
				"System Manager": (1, 1, 1, 1),
				"Sales Manager": (1, 1, 1, 1),
				"Sales User": (1, 0, 0, 0),
			},
		)

	def test_a_sales_user_cannot_change_anything_once_the_docperm_is_read_only(self):
		# the client data (Custom DocPerm) is what makes a Sales User read-only; no role name is built in
		self.read_only_for_sales_user()
		self.assertFalse(frappe.has_permission(DOCTYPE, "write", user=SALES_USER))
		api.create_status(DOCTYPE, A)
		self.as_user(SALES_USER)
		calls = (
			lambda: api.create_status(DOCTYPE, B),
			lambda: api.update_status(DOCTYPE, A, color="red"),
			lambda: api.reorder_statuses(DOCTYPE, self.names()),
			lambda: api.rename_status(DOCTYPE, A, B),
			lambda: api.get_merge_preview(DOCTYPE, A),
			lambda: api.merge_status(DOCTYPE, A, self.names()[0], 0),
			lambda: api.delete_status(DOCTYPE, A),
			lambda: api.reconcile_kanban_views(DOCTYPE),
		)
		for call in calls:
			with self.assertRaises(frappe.PermissionError):
				call()
		self.assertTrue(frappe.db.exists(DOCTYPE, A))

	def test_the_same_user_is_a_manager_when_the_docperm_lets_him_write(self):
		# stock DocPerm: the Sales User may write status records, so the API serves him too
		self.set_docperms(
			DOCTYPE,
			{
				"System Manager": (1, 1, 1, 1),
				"Sales Manager": (1, 1, 1, 1),
				"Sales User": (1, 1, 1, 1),
			},
		)
		self.as_user(SALES_USER)
		self.assertEqual(api.create_status(DOCTYPE, A), A)
		self.assertEqual(api.get_statuses(DOCTYPE)["can"], {"create": True, "write": True, "delete": True})
		self.assertEqual(api.rename_status(DOCTYPE, A, B), B)
		self.assertEqual(api.delete_status(DOCTYPE, B), B)

	def test_a_role_without_the_write_right_is_not_a_manager_even_with_the_manager_role_name(self):
		# a Sales Manager whose DocPerm was taken away is refused: the role name alone grants nothing
		self.set_docperms(
			DOCTYPE,
			{"System Manager": (1, 1, 1, 1), "Sales Manager": (1, 0, 0, 0), "Sales User": (1, 0, 0, 0)},
		)
		self.as_user(MANAGER)
		with self.assertRaises(frappe.PermissionError):
			api.create_status(DOCTYPE, A)
		self.assertEqual(api.get_statuses(DOCTYPE)["can"], {"create": False, "write": False, "delete": False})

	def test_the_boot_hides_the_statuses_page_from_a_read_only_user_and_shows_it_to_the_manager(self):
		self.read_only_for_sales_user()
		self.read_only_for_sales_user(DEAL_DOCTYPE)
		self.as_user(SALES_USER)
		self.assertFalse(collect_settings_access()["Statuses"])
		self.as_user(MANAGER)
		self.assertTrue(collect_settings_access()["Statuses"])

	def test_the_docperm_is_not_bypassed_for_a_manager(self):
		api.create_status(DOCTYPE, A)
		self.as_user(MANAGER)
		real = frappe.has_permission

		def deny_write(doctype=None, ptype="read", *args, **kwargs):
			if doctype == DOCTYPE and ptype in ("write", "delete", "create"):
				if kwargs.get("throw"):
					frappe.throw("no right", frappe.PermissionError)
				return False
			return real(doctype, ptype, *args, **kwargs)

		with patch("frappe.has_permission", side_effect=deny_write):
			with self.assertRaises(frappe.PermissionError):
				api.update_status(DOCTYPE, A, color="red")
			with self.assertRaises(frappe.PermissionError):
				api.delete_status(DOCTYPE, A)
			self.assertFalse(api.get_statuses(DOCTYPE)["can"]["write"])
		self.assertTrue(frappe.db.exists(DOCTYPE, A))

	# --- create ------------------------------------------------------------------------------

	def test_create_appends_at_the_end_and_becomes_a_visible_column(self):
		board = self.view("board", *self.names()[:2])
		hidden = self.view("hidden", *self.names()[:1], {"name": self.names()[1], "delete": True})
		self.as_user(MANAGER)

		name = api.create_status(DOCTYPE, f"  {A}  ", color="green", type="Ongoing")

		self.assertEqual(name, A)
		self.assertEqual(self.names()[-1], A)
		row = frappe.db.get_value(DOCTYPE, A, ["color", "type", "position"], as_dict=True)
		self.assertEqual((row.color, row.type), ("green", "Ongoing"))
		self.assertEqual(row.position, max(self.positions.values() or [0]) + 1)
		self.assertIn(A, self.columns(board))
		self.assertIn(A, self.columns(hidden))
		column = [
			c
			for c in json.loads(frappe.db.get_value("CRM View Settings", board, "kanban_columns"))
			if c["name"] == A
		]
		self.assertNotIn("delete", column[0])
		# only the new status was added, not every other missing one
		self.assertEqual(len(self.columns(board)), 3)

	def test_create_refuses_empty_duplicate_long_and_unknown_values(self):
		api.create_status(DOCTYPE, A)
		for kwargs in (
			{"name": "   "},
			{"name": A},
			{"name": "x" * 141},
			{"name": B, "color": "chartreuse"},
			{"name": B, "type": "Maybe"},
		):
			with self.assertRaises((frappe.ValidationError, frappe.DuplicateEntryError)):
				api.create_status(DOCTYPE, **kwargs)
		self.assertFalse(frappe.db.exists(DOCTYPE, B))

	def test_a_deal_status_gets_its_probability(self):
		name = api.create_status(DEAL_DOCTYPE, A, probability=40)
		try:
			self.assertEqual(frappe.db.get_value(DEAL_DOCTYPE, name, "probability"), 40)
			with self.assertRaises(frappe.ValidationError):
				api.create_status(DEAL_DOCTYPE, B, probability=140)
		finally:
			frappe.delete_doc(DEAL_DOCTYPE, name, force=True)

	# --- update ------------------------------------------------------------------------------

	def test_update_changes_colour_and_type_and_keeps_the_rest(self):
		api.create_status(DOCTYPE, A, color="blue")

		api.update_status(DOCTYPE, A, type="Won")
		api.update_status(DOCTYPE, A, color="red")

		row = frappe.db.get_value(DOCTYPE, A, ["color", "type"], as_dict=True)
		self.assertEqual((row.color, row.type), ("red", "Won"))
		with self.assertRaises(frappe.ValidationError):
			api.update_status(DOCTYPE, A, color="nope")
		with self.assertRaises(frappe.ValidationError):
			api.update_status(DOCTYPE, A, probability=10)  # a Lead status has none

	def test_the_first_status_cannot_become_a_closed_state(self):
		first = self.names()[0]
		with self.assertRaises(frappe.ValidationError):
			api.update_status(DOCTYPE, first, type="Lost")
		self.assertNotEqual(frappe.db.get_value(DOCTYPE, first, "type"), "Lost")

	def test_a_status_that_vanished_while_the_page_was_open_is_reported(self):
		with self.assertRaises(frappe.DoesNotExistError):
			api.update_status(DOCTYPE, A, color="red")

	# --- reorder -----------------------------------------------------------------------------

	def test_reorder_renumbers_and_the_unarranged_boards_follow(self):
		order = self.names()
		if len(order) < 3:
			api.create_status(DOCTYPE, A)
			api.create_status(DOCTYPE, B)
			order = self.names()
		unarranged = self.view("unarranged", *order)
		arranged = self.view("arranged", *reversed(order))
		new_order = [order[2], *order[:2], *order[3:]]

		result = api.reorder_statuses(DOCTYPE, json.dumps(new_order))

		self.assertEqual(self.names(), new_order)
		self.assertEqual(
			[row.position for row in frappe.get_all(DOCTYPE, fields=["position"], order_by="position asc")],
			list(range(1, len(order) + 1)),
		)
		self.assertEqual(self.columns(unarranged), new_order)
		self.assertEqual(self.columns(arranged), list(reversed(order)))
		self.assertEqual(result["views"], [unarranged])
		# the same order again: nothing to do
		self.assertEqual(api.reorder_statuses(DOCTYPE, json.dumps(new_order))["changed"], 0)

	def test_reorder_refuses_a_stale_or_broken_list(self):
		order = self.names()
		api.create_status(DOCTYPE, A)
		for names in (order, [*order, A, A], [*order[:-1], "ZZ unknown", A], "not a list", None):
			with self.assertRaises(frappe.ValidationError):
				api.reorder_statuses(DOCTYPE, json.dumps(names))
		self.assertEqual(self.names()[-1], A)

	def test_reorder_cannot_put_a_closed_state_first(self):
		api.create_status(DOCTYPE, A, type="Lost")
		order = self.names()
		with self.assertRaises(frappe.ValidationError):
			api.reorder_statuses(DOCTYPE, json.dumps([A, *[n for n in order if n != A]]))
		self.assertEqual(self.names(), order)

	# --- rename ------------------------------------------------------------------------------

	def test_rename_follows_records_and_boards_and_a_taken_name_points_to_the_merge(self):
		api.create_status(DOCTYPE, A)
		api.create_status(DOCTYPE, B)
		lead = self.lead(A)
		board = self.view("rename", self.names()[0], A)

		with self.assertRaises(frappe.DuplicateEntryError):
			api.rename_status(DOCTYPE, A, B)
		self.assertEqual(api.rename_status(DOCTYPE, A, f" {C} "), C)

		self.assertEqual(frappe.db.get_value("CRM Lead", lead, "status"), C)
		self.assertEqual(frappe.db.get_value(DOCTYPE, C, "lead_status"), C)
		self.assertEqual(self.columns(board), [self.names()[0], C])
		self.assertFalse(frappe.db.exists(DOCTYPE, A))
		with self.assertRaises(frappe.ValidationError):
			api.rename_status(DOCTYPE, C, "  ")

	# --- merge -------------------------------------------------------------------------------

	def test_the_merge_preview_counts_what_would_move(self):
		api.create_status(DOCTYPE, A, type="Won")
		api.create_status(DOCTYPE, B, type="Open")
		self.lead(A)
		self.lead(A)
		self.view("preview", self.names()[0], A)

		preview = api.get_merge_preview(DOCTYPE, A, B)

		self.assertEqual(preview["total"], sum(row["count"] for row in preview["records"]))
		self.assertGreaterEqual(preview["total"], 2)
		self.assertEqual([view["label"] for view in preview["views"]], [f"{MARKER} preview"])
		self.assertEqual(preview["type"], "Won")
		self.assertEqual(preview["target"], {"name": B, "type": "Open"})
		self.assertFalse(preview["is_last"])

	def test_merge_needs_the_confirmed_number_and_moves_nothing_without_it(self):
		api.create_status(DOCTYPE, A)
		api.create_status(DOCTYPE, B)
		lead = self.lead(A)
		total = api.get_merge_preview(DOCTYPE, A, B)["total"]

		for wrong in (0, total - 1, total + 1, None, "x"):
			with self.assertRaises(frappe.ValidationError):
				api.merge_status(DOCTYPE, A, B, wrong)

		self.assertEqual(frappe.db.get_value("CRM Lead", lead, "status"), A)
		self.assertTrue(frappe.db.exists(DOCTYPE, A))

	def test_merge_moves_the_records_joins_the_boards_logs_and_fires_the_event_hook(self):
		api.create_status(DOCTYPE, A)
		api.create_status(DOCTYPE, B)
		lead = self.lead(A)
		board = self.view("merge", self.names()[0], A, B)
		total = api.get_merge_preview(DOCTYPE, A, B)["total"]
		calls = []

		def listener(**kwargs):
			calls.append(kwargs)

		self.as_user(MANAGER)
		with patch("frappe.get_hooks", side_effect=hooks_with("crm_status_merged", [f"{__name__}.listener"])):
			with patch.object(__import__(__name__, fromlist=["x"]), "listener", listener, create=True):
				result = api.merge_status(DOCTYPE, A, B, total)

		self.assertEqual(frappe.db.get_value("CRM Lead", lead, "status"), B)
		self.assertFalse(frappe.db.exists(DOCTYPE, A))
		self.assertEqual(self.columns(board), [self.names()[0], B])
		self.assertEqual((result["old"], result["target"], result["records"]), (A, B, total))
		self.assertEqual(result["hook_failures"], [])
		self.assertEqual(len(calls), 1)
		self.assertEqual(
			(calls[0]["doctype"], calls[0]["old"], calls[0]["target"], calls[0]["summary"]["records"]),
			(DOCTYPE, A, B, total),
		)
		self.assertEqual(calls[0]["summary"]["user"], MANAGER)
		comments = frappe.get_all(
			"Comment",
			filters={"reference_doctype": DOCTYPE, "reference_name": B, "comment_type": "Info"},
			pluck="content",
		)
		self.assertTrue(any(MANAGER in text and str(total) in text for text in comments))

	def test_a_failing_event_hook_is_logged_and_announced_but_the_merge_stays(self):
		api.create_status(DOCTYPE, A)
		api.create_status(DOCTYPE, B)
		self.lead(A)
		total = api.get_merge_preview(DOCTYPE, A, B)["total"]
		errors = frappe.db.count("Error Log")

		with (
			patch(
				"frappe.get_hooks",
				side_effect=hooks_with("crm_status_merged", ["crm.tests.test_status_settings.broken_hook"]),
			),
			patch("frappe.msgprint") as msgprint,
		):
			result = api.merge_status(DOCTYPE, A, B, total)

		self.assertEqual(result["hook_failures"], ["crm.tests.test_status_settings.broken_hook"])
		self.assertFalse(frappe.db.exists(DOCTYPE, A))
		self.assertGreater(frappe.db.count("Error Log"), errors)
		self.assertTrue(any("broken_hook" in str(call.args[0]) for call in msgprint.call_args_list))

	def test_a_failing_merge_leaves_the_old_status_untouched(self):
		api.create_status(DOCTYPE, A)
		api.create_status(DOCTYPE, B)
		lead = self.lead(A)
		total = api.get_merge_preview(DOCTYPE, A, B)["total"]

		frappe.db.savepoint("zz_merge")
		with patch("frappe.rename_doc", side_effect=RuntimeError("boom")):
			with self.assertRaises(RuntimeError):
				api.merge_status(DOCTYPE, A, B, total)
		frappe.db.rollback(save_point="zz_merge")

		self.assertEqual(frappe.db.get_value("CRM Lead", lead, "status"), A)
		self.assertTrue(frappe.db.exists(DOCTYPE, A))

	def test_merge_refuses_itself_a_missing_target_and_an_invalid_starting_state(self):
		first = self.names()[0]
		api.create_status(DOCTYPE, A, type="Won")
		for args in ((A, A), (A, B), (B, A)):
			with self.assertRaises((frappe.ValidationError, frappe.DoesNotExistError)):
				api.merge_status(DOCTYPE, *args, 0)
		# the first status goes away: the next one becomes the starting state, and it is Won
		api.reorder_statuses(
			DOCTYPE, json.dumps([first, A, *[n for n in self.names() if n not in (first, A)]])
		)
		frappe.db.set_value(DOCTYPE, first, "type", "Open")
		others = [n for n in self.names() if n not in (first, A)]
		if others:
			frappe.db.set_value(DOCTYPE, others[0], "type", "Open")
		with self.assertRaises(frappe.ValidationError):
			api.merge_status(DOCTYPE, first, A, api.get_merge_preview(DOCTYPE, first, A)["total"])

	# --- delete ------------------------------------------------------------------------------

	def test_an_unused_status_is_deleted_and_leaves_the_boards(self):
		api.create_status(DOCTYPE, A)
		board = self.view("delete", self.names()[0], A)

		self.assertEqual(api.delete_status(DOCTYPE, A), A)

		self.assertFalse(frappe.db.exists(DOCTYPE, A))
		self.assertEqual(self.columns(board), [self.names()[0]])

	def test_a_used_status_is_never_deleted(self):
		api.create_status(DOCTYPE, A)
		self.lead(A)

		with self.assertRaises(frappe.LinkExistsError):
			api.delete_status(DOCTYPE, A)
		self.assertTrue(frappe.db.exists(DOCTYPE, A))

	def test_a_status_other_apps_depend_on_is_never_deleted(self):
		api.create_status(DOCTYPE, A)
		provider = [{"label": "Checks", "doctype": "Status Check", "count": 2, "names": ["x", "y"]}]
		with (
			patch(
				"frappe.get_hooks",
				side_effect=hooks_with("crm_where_used", [f"{__name__}.where_used_provider"]),
			),
			patch.object(
				__import__(__name__, fromlist=["x"]),
				"where_used_provider",
				lambda doctype, name: provider,
				create=True,
			),
		):
			with self.assertRaises(frappe.LinkExistsError):
				api.delete_status(DOCTYPE, A)
			self.assertEqual(api.get_merge_preview(DOCTYPE, A)["total"], 2)
		self.assertTrue(frappe.db.exists(DOCTYPE, A))

	def test_the_last_status_cannot_be_deleted(self):
		with patch.object(status_views, "status_order", return_value=[A]):
			with patch.object(api, "status_order", return_value=[A]):
				with self.assertRaises(frappe.ValidationError):
					api.delete_status(DOCTYPE, self.names()[0])

	# --- the doc hooks (Desk and REST paths) -------------------------------------------------

	def test_a_status_added_in_the_desk_becomes_a_column_and_a_deleted_one_leaves(self):
		board = self.view("desk", self.names()[0])
		doc = frappe.get_doc(
			{"doctype": DOCTYPE, "lead_status": A, "color": "gray", "type": "Open", "position": 500}
		).insert()
		self.assertEqual(self.columns(board), [self.names()[0], A])

		frappe.delete_doc(DOCTYPE, A)
		self.assertEqual(self.columns(board), [self.names()[0]])
		self.assertEqual(doc.name, A)

	def test_a_position_edited_in_the_desk_reorders_only_the_unarranged_boards(self):
		api.create_status(DOCTYPE, A)
		api.create_status(DOCTYPE, B)
		order = self.names()
		unarranged = self.view("desk-unarranged", *order)
		arranged = self.view("desk-arranged", *reversed(order))

		doc = frappe.get_doc(DOCTYPE, B)
		doc.position = 0
		doc.save()

		self.assertEqual(self.columns(unarranged)[0], B)
		self.assertEqual(self.columns(arranged), list(reversed(order)))

	def test_a_failing_board_update_never_blocks_saving_a_status(self):
		errors = frappe.db.count("Error Log")
		with patch.object(status_views, "reconcile_views", side_effect=RuntimeError("boom")):
			frappe.get_doc(
				{"doctype": DOCTYPE, "lead_status": A, "color": "gray", "type": "Open", "position": 500}
			).insert()
		self.assertTrue(frappe.db.exists(DOCTYPE, A))
		self.assertGreater(frappe.db.count("Error Log"), errors)

	def test_a_board_update_that_fails_half_way_leaves_no_board_half_updated(self):
		order = self.names()
		first = self.view("half-first", *order)
		second = self.view("half-second", *order)
		real = frappe.db.set_value
		calls = []

		def set_value_then_fail(doctype, name, field, value=None, *args, **kwargs):
			if doctype != "CRM View Settings":
				return real(doctype, name, field, value, *args, **kwargs)
			calls.append(name)
			if len(calls) == 2:
				raise RuntimeError("boom")
			return real(doctype, name, field, value, *args, **kwargs)

		with patch.object(frappe.db, "set_value", set_value_then_fail):
			frappe.get_doc(
				{"doctype": DOCTYPE, "lead_status": A, "color": "gray", "type": "Open", "position": 500}
			).insert()

		self.assertTrue(frappe.db.exists(DOCTYPE, A))
		self.assertEqual(self.columns(first), order)
		self.assertEqual(self.columns(second), order)

	# --- repair ------------------------------------------------------------------------------

	def test_reconcile_repairs_every_board_skips_broken_json_and_is_idempotent(self):
		order = self.names()
		stale = self.view("stale", order[0], "ZZ gone")
		broken = self.view("broken", order[0], kanban_columns="{not json")
		frappe.db.set_value("CRM View Settings", broken, "kanban_columns", "{not json")
		other = self.view("other-field", "Whatever", column_field="offer_category")
		self.as_user(MANAGER)

		first = api.reconcile_kanban_views(DOCTYPE)
		second = api.reconcile_kanban_views(DOCTYPE)

		self.assertEqual(self.columns(stale), order)
		self.assertEqual(frappe.db.get_value("CRM View Settings", broken, "kanban_columns"), "{not json")
		self.assertEqual(first["skipped"], [broken])
		self.assertGreaterEqual(first["updated"], 1)
		self.assertEqual(second["updated"], 0)
		self.assertEqual(self.columns(other), ["Whatever"])

	def test_reload_columns_on_a_status_board_adds_visible_columns_and_drops_dead_ones(self):
		order = self.names()
		board = self.view("reload", order[0], "ZZ gone", {"name": order[1], "delete": True})
		other = self.view("reload-other", "Whatever", column_field="source")

		result = fetch_and_update_kanban_columns(board)

		self.assertEqual(self.columns(board), order)
		self.assertEqual(json.loads(result)[1]["delete"], True)  # a column the user hid stays hidden
		self.assertTrue(all("delete" not in c for c in json.loads(result)[2:]))
		# a board that is not about statuses: a column of a value that does not exist goes,
		# existing values come in hidden
		others = json.loads(fetch_and_update_kanban_columns(other))
		self.assertNotIn("Whatever", [column["name"] for column in others])
		self.assertTrue(others and all(column["delete"] for column in others))

	def test_a_removed_column_field_or_doctype_is_not_the_status_business_of_a_board(self):
		gone_field = frappe._dict(dt="CRM Lead", column_field="zz_removed_field")
		gone_doctype = frappe._dict(dt="ZZ Removed DocType", column_field="status")
		status = frappe._dict(dt="CRM Lead", column_field="status")
		deal_status = frappe._dict(dt="CRM Deal", column_field="status")
		task_status = frappe._dict(dt="CRM Task", column_field="status")

		self.assertIsNone(status_views.linked_status_doctype(gone_field))
		self.assertIsNone(status_views.linked_status_doctype(gone_doctype))
		self.assertEqual(status_views.linked_status_doctype(status), DOCTYPE)
		self.assertEqual(status_views.linked_status_doctype(deal_status), DEAL_DOCTYPE)
		# a Select status field of another doctype is not a status list
		self.assertIsNone(status_views.linked_status_doctype(task_status))

		# a board whose column field was removed is skipped by the reconcile, nothing breaks
		board = self.view("removed-field", self.names()[0], column_field="zz_removed_field")
		self.assertEqual(api.reconcile_kanban_views(DOCTYPE)["skipped"], [])
		self.assertEqual(self.columns(board), [self.names()[0]])

	# --- the default kanban columns ----------------------------------------------------------

	def test_a_board_without_saved_columns_lists_the_columns_by_position(self):
		order = self.names()
		if len(order) < 3:
			api.create_status(DOCTYPE, A)
			api.create_status(DOCTYPE, B)
			order = self.names()
		new_order = [order[-1], *order[:-1]]
		frappe.db.set_value(DOCTYPE, order[-1], "type", "Open")
		api.reorder_statuses(DOCTYPE, json.dumps(new_order))

		data = get_data(
			"CRM Lead",
			{},
			"modified desc",
			column_field="status",
			view={"view_type": "kanban"},
			kanban_columns=[],
		)

		self.assertEqual([column["column"]["name"] for column in data["data"]], new_order)

	def test_a_status_doctype_without_position_keeps_the_old_order(self):
		self.assertEqual(status_views.status_order_by("User"), "modified asc")
		self.assertEqual(status_views.status_order_by(DOCTYPE), "position asc, modified asc")


def hooks_with(name, paths):
	real = frappe.get_hooks

	def get_hooks(hook=None, *args, **kwargs):
		if hook == name:
			return paths
		return real(hook, *args, **kwargs)

	return get_hooks


def broken_hook(**kwargs):
	raise RuntimeError("boom")
