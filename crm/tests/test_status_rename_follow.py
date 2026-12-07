import json
from unittest.mock import patch

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_field
from frappe.translate import get_user_translations

from crm.tests import CRMTestCase
from crm.utils import rename_follow

OLD = "ZZ Follow Old"
NEW = "ZZ Follow New"
OTHER = "ZZ Follow Other"
DOCTYPE = "CRM Lead Status"
FIELD = "zz_follow_status"
MARKER = "ZZ Follow view"


def kanban(*columns):
	return json.dumps([{"name": name, **extra} for name, extra in columns])


class TestStatusRenameFollow(CRMTestCase):
	def setUp(self):
		self.cleanup()
		self.addCleanup(self.cleanup)
		for name in (OLD, OTHER):
			self.make_status(name)

	def cleanup(self):
		frappe.db.delete("CRM View Settings", {"label": ["like", f"{MARKER}%"]})
		frappe.db.delete("Translation", {"source_text": ["in", [OLD, NEW, OTHER]]})
		frappe.db.delete("Client Script", {"name": "ZZ Follow script"})
		if frappe.db.exists("Custom Field", f"CRM Deal-{FIELD}"):
			frappe.delete_doc("Custom Field", f"CRM Deal-{FIELD}", force=True)
		frappe.db.delete("CRM Lead", {"first_name": "ZZ Follow lead"})
		for name in (OLD, NEW, OTHER):
			if frappe.db.exists(DOCTYPE, name):
				frappe.delete_doc(DOCTYPE, name, force=True)

	def make_status(self, name):
		return frappe.get_doc(
			{"doctype": DOCTYPE, "lead_status": name, "color": "gray", "type": "Open", "position": 99}
		).insert()

	def make_view(self, suffix, dt="CRM Lead", type="list", column_field="status", **values):
		doc = frappe.get_doc(
			{
				"doctype": "CRM View Settings",
				"label": f"{MARKER} {suffix}",
				"dt": dt,
				"type": type,
				"column_field": column_field,
				"user": "Administrator",
				**values,
			}
		)
		doc.insert(ignore_permissions=True)
		return doc.name

	def view(self, name):
		return frappe.db.get_value("CRM View Settings", name, ["filters", "kanban_columns"], as_dict=True)

	def translate(self, source, language, context=None):
		row = frappe.get_doc(
			{
				"doctype": "Translation",
				"language": language,
				"source_text": source,
				"translated_text": f"{language}:{source}",
				"context": context,
			}
		).insert()
		return row.name

	# --- views -------------------------------------------------------------------------------

	def test_rename_follows_filters_and_kanban_columns_of_every_view(self):
		kanban_view = self.make_view(
			"kanban",
			type="kanban",
			filters=json.dumps({"status": OLD, "email": ["LIKE", f"%{OLD}%"]}),
			kanban_columns=kanban((OLD, {"order": ["L1"]}), (OTHER, {})),
		)
		list_view = self.make_view("list", filters=json.dumps({"status": ["in", [OLD, OTHER]]}))
		other_doctype = self.make_view("task", dt="CRM Task", filters=json.dumps({"status": OLD}))
		other_field = self.make_view(
			"category kanban",
			type="kanban",
			column_field="offer_category",
			kanban_columns=kanban((OLD, {})),
		)

		frappe.rename_doc(DOCTYPE, OLD, NEW)

		view = self.view(kanban_view)
		self.assertEqual(json.loads(view.filters), {"status": NEW, "email": ["LIKE", f"%{OLD}%"]})
		self.assertEqual(json.loads(view.kanban_columns), [{"name": NEW, "order": ["L1"]}, {"name": OTHER}])
		self.assertEqual(json.loads(self.view(list_view).filters), {"status": ["in", [NEW, OTHER]]})
		# a Task status of the same name is a different thing, a column field that is not the status too
		self.assertEqual(json.loads(self.view(other_doctype).filters), {"status": OLD})
		self.assertEqual(json.loads(self.view(other_field).kanban_columns), [{"name": OLD}])

	def test_merge_joins_the_two_columns_and_dedupes_filters(self):
		self.make_status(NEW)
		view = self.make_view(
			"merge",
			type="kanban",
			filters=json.dumps({"status": ["in", [OLD, NEW]]}),
			kanban_columns=kanban(
				(OLD, {"order": ["L1", "L2"]}), (NEW, {"order": ["L2", "L3"], "delete": True})
			),
		)

		frappe.rename_doc(DOCTYPE, OLD, NEW, merge=True)

		data = self.view(view)
		self.assertEqual(json.loads(data.filters), {"status": ["in", [NEW]]})
		self.assertEqual(
			json.loads(data.kanban_columns), [{"name": NEW, "order": ["L2", "L3", "L1"], "delete": False}]
		)
		self.assertFalse(frappe.db.exists(DOCTYPE, OLD))

	def test_a_view_with_broken_json_is_left_alone_and_reported_the_rest_follows(self):
		broken = self.make_view("broken", filters="{not json")
		fine = self.make_view("fine", filters=json.dumps({"status": OLD}))
		errors = frappe.db.count("Error Log")

		with patch("frappe.msgprint") as msgprint:
			frappe.rename_doc(DOCTYPE, OLD, NEW)

		self.assertEqual(self.view(broken).filters, "{not json")
		self.assertEqual(json.loads(self.view(fine).filters), {"status": NEW})
		self.assertTrue(frappe.db.exists(DOCTYPE, NEW))
		self.assertGreater(frappe.db.count("Error Log"), errors)
		self.assertTrue(
			any(str(broken) in str(call.args[0]) for call in msgprint.call_args_list),
			"the renamer is told what was not followed",
		)

	def test_a_removed_link_field_or_doctype_does_not_break_the_rename(self):
		# a custom Link field to the status on another doctype is followed ...
		create_custom_field(
			"CRM Deal", {"fieldname": FIELD, "fieldtype": "Link", "options": DOCTYPE, "label": "ZZ Follow"}
		)
		deal_view = self.make_view("deal", dt="CRM Deal", filters=json.dumps({FIELD: OLD}))
		frappe.rename_doc(DOCTYPE, OLD, NEW)
		self.assertEqual(json.loads(self.view(deal_view).filters), {FIELD: NEW})

		# ... and once the field is gone the view is simply not the status' business any more
		frappe.delete_doc("Custom Field", f"CRM Deal-{FIELD}", force=True)
		frappe.clear_cache(doctype="CRM Deal")
		frappe.rename_doc(DOCTYPE, NEW, OLD)
		self.assertEqual(json.loads(self.view(deal_view).filters), {FIELD: NEW})

	def test_a_failing_step_does_not_stop_the_other_and_does_not_undo_the_rename(self):
		self.translate(OLD, "en", DOCTYPE)
		errors = frappe.db.count("Error Log")

		with (
			patch.object(rename_follow, "follow_in_views", side_effect=RuntimeError("boom")),
			patch("frappe.msgprint") as msgprint,
		):
			frappe.rename_doc(DOCTYPE, OLD, NEW)

		self.assertTrue(frappe.db.exists(DOCTYPE, NEW))
		self.assertEqual(frappe.db.count("Translation", {"source_text": NEW}), 1)
		self.assertGreater(frappe.db.count("Error Log"), errors)
		self.assertTrue(any("views" in str(call.args[0]) for call in msgprint.call_args_list))

	# --- translations ------------------------------------------------------------------------

	def test_translations_with_the_status_context_move_to_the_new_name(self):
		en = self.translate(OLD, "en", DOCTYPE)
		hu = self.translate(OLD, "hu", DOCTYPE)
		unrelated = self.translate(OLD, "de", "Some Other Context")

		frappe.rename_doc(DOCTYPE, OLD, NEW)

		self.assertEqual(frappe.db.get_value("Translation", en, "source_text"), NEW)
		self.assertEqual(frappe.db.get_value("Translation", hu, "source_text"), NEW)
		self.assertEqual(frappe.db.get_value("Translation", unrelated, "source_text"), OLD)
		# the browser cache of the language is dropped, the new name is translated at once
		self.assertEqual(get_user_translations("en").get(f"{NEW}:{DOCTYPE}"), f"en:{OLD}")
		self.assertNotIn(f"{OLD}:{DOCTYPE}", get_user_translations("en"))

	def test_translations_without_context_are_copied_never_moved(self):
		plain = self.translate(OLD, "en")

		frappe.rename_doc(DOCTYPE, OLD, NEW)

		self.assertEqual(frappe.db.get_value("Translation", plain, "source_text"), OLD)
		copy = frappe.get_all(
			"Translation", filters={"source_text": NEW}, fields=["language", "translated_text", "context"]
		)
		self.assertEqual(len(copy), 1)
		self.assertEqual((copy[0].language, copy[0].translated_text), ("en", f"en:{OLD}"))
		self.assertFalse(copy[0].context)

	def test_on_a_merge_the_translation_of_the_target_wins(self):
		self.make_status(NEW)
		old_en = self.translate(OLD, "en", DOCTYPE)
		old_hu = self.translate(OLD, "hu", DOCTYPE)
		new_en = self.translate(NEW, "en", DOCTYPE)

		frappe.rename_doc(DOCTYPE, OLD, NEW, merge=True)

		self.assertEqual(frappe.db.get_value("Translation", new_en, "translated_text"), f"en:{NEW}")
		self.assertFalse(frappe.db.exists("Translation", old_en), "the duplicate is deleted")
		self.assertEqual(frappe.db.get_value("Translation", old_hu, "source_text"), NEW)

	def test_a_rename_leaves_a_comment_on_the_status(self):
		self.translate(OLD, "en", DOCTYPE)
		frappe.rename_doc(DOCTYPE, OLD, NEW)
		comments = frappe.get_all(
			"Comment", filters={"reference_doctype": DOCTYPE, "reference_name": NEW}, pluck="content"
		)
		self.assertTrue(any("1 translation" in text for text in comments), comments)

	# --- where used ---------------------------------------------------------------------------

	def test_where_used_lists_records_views_translations_and_free_text(self):
		from crm.api.where_used import get_where_used

		frappe.get_doc({"doctype": "CRM Lead", "first_name": "ZZ Follow lead", "status": OLD}).insert()
		self.make_view("where", type="kanban", kanban_columns=kanban((OLD, {})))
		self.translate(OLD, "en", DOCTYPE)
		self.translate(OLD, "hu")
		frappe.get_doc(
			{
				"doctype": "Client Script",
				"name": "ZZ Follow script",
				"dt": "CRM Lead",
				"enabled": 0,
				"script": f'if (doc.status == "{OLD}") {{ }}',
			}
		).insert()

		used = get_where_used(DOCTYPE, OLD)

		records = {row["doctype"]: row for row in used["records"]}
		self.assertEqual(records["CRM Lead"]["count"], 1)
		self.assertEqual(records["CRM Lead"]["fields"], ["status"])
		self.assertEqual(len(records["CRM Lead"]["names"]), 1)
		self.assertNotIn("Comment", records)
		self.assertEqual([view["label"] for view in used["views"]], [f"{MARKER} where"])
		self.assertEqual(used["views"][0]["places"], ["kanban_columns"])
		self.assertEqual(used["translations"], {"with_context": 1, "without_context": 1})
		self.assertEqual([row["doctype"] for row in used["text_places"]], ["Client Script"])
		self.assertEqual(used["text_places"][0]["names"], ["ZZ Follow script"])
		self.assertTrue(used["in_use"])

	def test_where_used_of_an_unused_status_is_empty(self):
		from crm.api.where_used import get_where_used

		used = get_where_used(DOCTYPE, OTHER)
		self.assertEqual(
			(used["records"], used["views"], used["text_places"], used["extensions"]), ([], [], [], [])
		)
		self.assertFalse(used["in_use"])

	def test_where_used_text_search_treats_the_name_literally(self):
		from crm.api.where_used import _text_places

		frappe.get_doc(
			{
				"doctype": "Client Script",
				"name": "ZZ Follow script",
				"dt": "CRM Lead",
				"enabled": 0,
				"script": 'x = "Alpha_Beta"',
			}
		).insert()
		self.assertEqual(len(_text_places("Alpha_Beta")), 1)
		self.assertEqual(_text_places("AlphaXBeta"), [], "_ is not a wildcard")
		self.assertEqual(_text_places("Alpha%"), [], "% is not a wildcard")
		self.assertEqual(_text_places("Alpha_Bet"), [], "only whole quoted names count")

	def test_where_used_providers_add_their_places_and_a_failing_one_is_skipped(self):
		from crm.api.where_used import get_where_used

		def good(doctype, name):
			return [
				{"label": "Status checks", "doctype": "Status Check", "count": 2, "names": ["A", "B"]},
				{"label": "ignored: no count", "count": 0},
				"not a dict",
			]

		def boom(doctype, name):
			raise RuntimeError("provider down")

		real_get_hooks, real_get_attr = frappe.get_hooks, frappe.get_attr
		providers = {"tests.good": good, "tests.boom": boom}

		def get_hooks(name=None, *args, **kwargs):
			if name == "crm_where_used":
				return list(providers)
			return real_get_hooks(name, *args, **kwargs)

		def get_attr(path):
			return providers.get(path) or real_get_attr(path)

		with patch("frappe.get_hooks", get_hooks), patch("frappe.get_attr", get_attr):
			used = get_where_used(DOCTYPE, OTHER)

		self.assertEqual(
			used["extensions"],
			[{"label": "Status checks", "doctype": "Status Check", "count": 2, "names": ["A", "B"]}],
		)
		self.assertTrue(used["in_use"])

	def test_where_used_needs_read_access_to_the_record(self):
		from crm.api.where_used import get_where_used

		user = "zz.follow.nobody@example.com"
		if not frappe.db.exists("User", user):
			frappe.get_doc(
				{"doctype": "User", "email": user, "first_name": "Nobody", "send_welcome_email": 0}
			).insert(ignore_permissions=True)
		self.addCleanup(frappe.delete_doc, "User", user, force=True, ignore_permissions=True)
		with self.set_user(user), self.assertRaises(frappe.PermissionError):
			get_where_used(DOCTYPE, OTHER)

	def test_where_used_names_only_the_records_the_user_may_read(self):
		from crm.api.where_used import _place

		def has_permission(doctype, ptype="read", doc=None, **kwargs):
			return doc != "SECRET"

		with patch("crm.api.where_used.frappe.has_permission", has_permission):
			place = _place("CRM Lead", 2, ["VISIBLE", "SECRET"])

		self.assertEqual(place["names"], ["VISIBLE"])
		self.assertEqual(place["count"], 2)
