import json

import frappe

SECTION = "lost_reason_section"

LOST_REASON_SECTION = {
	"name": SECTION,
	"label": "Lost Reason",
	"opened": True,
	"columns": [
		{
			"name": "lost_reason_column",
			"fields": ["lost_reason", "lost_notes"],
		}
	],
}


def execute():
	"""Give the Lead and Deal Side Panel of an existing site the Lost Reason section.

	A record's save used to add this section to the shared layout when its status was Lost and to drop it when it
	left Lost, so a site's layout had the section or not by whichever record was saved last. The section is now a fixed
	part of the layout, and the record page shows it only on a Lost record. The patch puts it where the save hook put it
	(after the Contacts section, else first) in every layout that lacks it."""
	for doctype in ("CRM Lead", "CRM Deal"):
		name = f"{doctype}-Side Panel"
		if not frappe.db.exists("CRM Fields Layout", name):
			continue

		sections = json.loads(frappe.db.get_value("CRM Fields Layout", name, "layout") or "[]")
		new_sections = with_lost_reason_section(sections)
		if new_sections is not None:
			frappe.db.set_value("CRM Fields Layout", name, "layout", json.dumps(new_sections))


def with_lost_reason_section(sections: list) -> list | None:
	"""`sections` with the Lost Reason section, or None when the layout needs no change.

	No change: the layout is empty (it shows nothing), already has the section, or a project already placed
	`lost_reason` into a section of its own."""
	if not sections:
		return None
	if any(section.get("name") == SECTION for section in sections):
		return None
	if any("lost_reason" in column.get("fields", []) for section in sections for column in section.get("columns", [])):
		return None

	at = 1 if sections[0].get("name") == "contacts_section" else 0
	return [*sections[:at], LOST_REASON_SECTION, *sections[at:]]
