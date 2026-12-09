"""Header text of a list column.

A saved list view stores each column's `label`, and the list sends the labels back when the view is
saved again, so what is stored is display text frozen in the language and wording of that day (a
status column saved as "Állapot" keeps that after the translation became "Státusz"). A column the
user did not rename therefore takes its header from where the text comes from: the list's default
column for that field, or else the field's label - both translated now. A column the user renamed
carries `custom_label` and keeps its stored text.
"""

import frappe
from frappe import _
from frappe.model import default_fields

# the list's own pseudo columns have no field label to follow
_KEEPS_STORED_LABEL = {*default_fields, "_assign", "_comments", "_liked_by", "_seen", "_user_tags"}


def column_label(column: dict, default_labels: dict, meta) -> str:
	"""Translated header of `column` (a dict with `key`, `label`, optionally `custom_label`)."""
	stored = column.get("label")
	if column.get("custom_label"):
		return _(stored)

	key = column.get("key")
	source = default_labels.get(key)
	if not source and key and key not in _KEEPS_STORED_LABEL:
		field = meta.get_field(key)
		source = field.label if field else None
	return _(source or stored)
