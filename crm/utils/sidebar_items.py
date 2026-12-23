# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import re

import frappe

KEY = re.compile(r"^[A-Za-z0-9_-]+$")


def collect_sidebar_items(hooks: list[str]) -> list[dict]:
	"""Merge the menu items of the ``crm_sidebar_items`` hook callables (``() -> list[dict]``).

	Runs inside the CRM boot, so it never raises: a broken hook or descriptor is logged and skipped,
	and of two items with one key the first one stays.
	"""
	items: dict[str, dict] = {}
	for path in hooks or []:
		try:
			for raw in frappe.get_attr(path)():
				key, label, icon = raw["key"], raw["label"], raw["icon"]
				if not KEY.match(key) or not label or not KEY.match(icon):
					raise ValueError(f"{path}: invalid sidebar item {raw!r}")
				items.setdefault(
					key, {"key": key, "label": label, "icon": icon, "tooltip": raw.get("tooltip") or label}
				)
		except Exception:
			try:
				frappe.log_error(title=f"CRM sidebar item failed: {path}")
			except Exception:
				pass  # logging must not break the page load either
	return list(items.values())
