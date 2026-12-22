# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe

# the descriptor rules (key, icon, url) are the same as for the Settings pages of other apps
from crm.utils.settings_pages import _ICON, _KEY, _URL, _log

# Record pages that can take extra tabs; anything else in `doctypes` is dropped.
DOCTYPES = ("CRM Lead", "CRM Deal", "Contact")
# a tab without `doctypes` is made for the records of the sales process, not for the Contact page
DEFAULT_DOCTYPES = ["CRM Lead", "CRM Deal"]
DEFAULT_ICON = "puzzle"


def collect_record_tabs(hooks: list[str], roles: list[str] | set[str] | None) -> list[dict]:
	"""Collect the extra tabs of the Lead, Deal and Contact pages that other apps register through ``crm_record_tabs``.

	Each hook is a dotted path to a ``callable() -> list[dict] | dict``. A tab descriptor:

	``key``         required, ``[A-Za-z0-9_-]`` up to 64 chars, unique (the first one wins); also the key the
	                bundle registers with. Must differ from the keys of the bundle's Settings pages
	``label``       required, already translated by the app (``_()``)
	``bundle_url``  required, a site-local path (``/assets/...``) or ``https://`` URL of the script
	``icon``        optional lucide icon name (default ``puzzle``)
	``doctypes``    optional list of ``CRM Lead`` / ``CRM Deal`` / ``Contact`` (default Lead and Deal)
	``after``       optional ``value`` of a built-in tab to put the tab after (default: at the end)
	``css_url``     optional stylesheet of the bundle
	``contract``    optional integer, the host contract version the bundle was built for (default 1)
	``roles``       optional list of roles that see the tab (default: everybody who can open the record)

	``roles`` is only filtered here; the bundle's own API has to check permissions on the record.
	The result lists the visible tabs in hook order without ``roles``.

	This runs inside the CRM boot, so it must never raise: a hook that fails to import, raises or
	returns something else, and every descriptor that is not valid, is logged and skipped; the
	other tabs stay.
	"""
	user_roles = set(roles or [])
	tabs: list[dict] = []
	seen: set[str] = set()
	for path in hooks or []:
		try:
			result = frappe.get_attr(path)()
			if isinstance(result, dict):
				result = [result]
			if not isinstance(result, list | tuple):
				raise TypeError(f"{path} returned {type(result).__name__}, expected list or dict")
		except Exception:
			_log(f"CRM record tabs failed: {path}")
			continue

		for raw in result:
			try:
				tab, allowed_roles = _validate(raw)
				if tab["key"] in seen:
					raise ValueError(f"duplicate key {tab['key']}")
				seen.add(tab["key"])
			except Exception as error:
				_log(f"CRM record tab ignored: {path}", str(error))
				continue
			if allowed_roles is None or user_roles.intersection(allowed_roles):
				tabs.append(tab)
	return tabs


def _validate(raw) -> tuple[dict, list[str] | None]:
	if not isinstance(raw, dict):
		raise TypeError(f"descriptor is {type(raw).__name__}, expected dict")

	key = raw.get("key")
	if not isinstance(key, str) or not _KEY.fullmatch(key):
		raise ValueError(f"invalid key {key!r}")

	label = raw.get("label")
	if not isinstance(label, str) or not label.strip() or len(label) > 80:
		raise ValueError(f"invalid label for {key}")

	bundle_url = raw.get("bundle_url")
	if not isinstance(bundle_url, str) or not _URL.fullmatch(bundle_url):
		raise ValueError(f"invalid bundle_url for {key}")

	contract = raw.get("contract", 1)
	if isinstance(contract, bool) or not isinstance(contract, int) or contract < 1:
		raise ValueError(f"invalid contract for {key}")

	icon = raw.get("icon")
	icon = icon.removeprefix("lucide-") if isinstance(icon, str) else ""
	if not _ICON.fullmatch(icon):
		icon = DEFAULT_ICON

	doctypes = raw.get("doctypes")
	if doctypes is None:
		doctypes = list(DEFAULT_DOCTYPES)
	elif not isinstance(doctypes, list | tuple) or not all(isinstance(d, str) for d in doctypes):
		raise ValueError(f"invalid doctypes for {key}")
	else:
		doctypes = [d for d in DOCTYPES if d in doctypes]
		if not doctypes:
			raise ValueError(f"{key}: doctypes names none of CRM Lead, CRM Deal and Contact")

	after = raw.get("after")
	if after is not None and (not isinstance(after, str) or not _KEY.fullmatch(after)):
		raise ValueError(f"invalid after for {key}")

	tab = {
		"key": key,
		"label": label.strip(),
		"icon": icon,
		"doctypes": doctypes,
		"bundle_url": bundle_url,
		"contract": contract,
	}
	if after:
		tab["after"] = after
	css_url = raw.get("css_url")
	if isinstance(css_url, str) and _URL.fullmatch(css_url):
		tab["css_url"] = css_url

	roles = raw.get("roles")
	if roles is not None and (
		not isinstance(roles, list | tuple) or not all(isinstance(role, str) for role in roles)
	):
		raise ValueError(f"invalid roles for {key}")
	return tab, (list(roles) if roles is not None else None)
