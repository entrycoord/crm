"""The Lost Reason section of the Lead and Deal Side Panel: a fixed part of the layout, never edited by a record's save.

The record page shows it on a Lost record only (`frontend/tests/unit/lostReasonSection.test.js`). Every test rolls back.
"""

import json

import frappe

from crm.patches.v1_0.add_lost_reason_section_to_side_panels import (
	SECTION,
	execute,
	with_lost_reason_section,
)
from crm.tests import CRMTestCase

SIDE_PANELS = ("CRM Lead-Side Panel", "CRM Deal-Side Panel")


def section(name, *fields):
	return {"name": name, "label": name, "columns": [{"name": f"{name}_c", "fields": list(fields)}]}


def names(sections):
	return [s["name"] for s in sections]


def layout_row(name):
	return frappe.db.get_value("CRM Fields Layout", name, ["layout", "modified"], as_dict=True)


class TestLostReasonSectionLayout(CRMTestCase):
	"""The layout function of the patch (no site data needed)."""

	def test_goes_first_when_there_is_no_contacts_section(self):
		result = with_lost_reason_section([section("a", "x"), section("b", "y")])
		self.assertEqual(names(result), [SECTION, "a", "b"])
		self.assertEqual(result[0]["columns"][0]["fields"], ["lost_reason", "lost_notes"])

	def test_goes_after_the_contacts_section(self):
		result = with_lost_reason_section([section("contacts_section"), section("b", "y")])
		self.assertEqual(names(result), ["contacts_section", SECTION, "b"])

	def test_leaves_a_layout_that_has_it_alone(self):
		self.assertIsNone(with_lost_reason_section([section(SECTION, "lost_reason"), section("b")]))

	def test_leaves_a_layout_that_holds_the_field_in_a_section_of_its_own(self):
		self.assertIsNone(with_lost_reason_section([section("a"), section("closing", "followup", "lost_reason")]))

	def test_leaves_an_empty_layout_alone(self):
		self.assertIsNone(with_lost_reason_section([]))

	def test_sections_without_columns_do_not_break_it(self):
		result = with_lost_reason_section([{"name": "plain", "label": "plain"}, section("b", "y")])
		self.assertEqual(names(result), [SECTION, "plain", "b"])

	def test_the_result_is_stable(self):
		once = with_lost_reason_section([section("contacts_section"), section("b")])
		self.assertIsNone(with_lost_reason_section(once))


class TestLostReasonSectionOnTheSite(CRMTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.db.rollback)

	def test_a_fresh_install_has_the_section_in_both_side_panels(self):
		for name in SIDE_PANELS:
			if frappe.db.exists("CRM Fields Layout", name):
				self.assertIn(SECTION, names(json.loads(layout_row(name).layout)), name)

	def test_the_patch_adds_the_section_to_a_layout_that_lost_it_and_is_repeatable(self):
		name = "CRM Lead-Side Panel"
		if not frappe.db.exists("CRM Fields Layout", name):
			self.skipTest("no Lead Side Panel on this site")
		sections = [s for s in json.loads(layout_row(name).layout) if s["name"] != SECTION]
		frappe.db.set_value("CRM Fields Layout", name, "layout", json.dumps(sections))

		execute()
		after_first = layout_row(name).layout
		self.assertIn(SECTION, names(json.loads(after_first)))
		execute()
		self.assertEqual(layout_row(name).layout, after_first, "a second run changes nothing")

	def test_saving_a_lead_that_becomes_lost_does_not_write_the_layout(self):
		lost = frappe.get_all("CRM Lead Status", filters={"type": "Lost"}, pluck="name", limit=1)
		reason = frappe.get_all("CRM Lost Reason", filters={"name": ["!=", "Other"]}, pluck="name", limit=1)  # "Other" needs notes
		if not (lost and reason and frappe.db.exists("CRM Fields Layout", "CRM Lead-Side Panel")):
			self.skipTest("no Lost status, Lost Reason or Lead Side Panel on this site")
		before = layout_row("CRM Lead-Side Panel")

		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "Lost Reason Test"}).insert()
		lead.status, lead.lost_reason = lost[0], reason[0]
		lead.save()
		lead.status = frappe.get_all("CRM Lead Status", filters={"type": ["!=", "Lost"]}, pluck="name", limit=1)[0]
		lead.save()

		self.assertEqual(layout_row("CRM Lead-Side Panel"), before, "the shared layout stays as it was")
