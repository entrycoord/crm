# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import re

import frappe

# a site-local path ("/..." but not protocol-relative "//...") or an https URL,
# without whitespace, quotes or angle brackets so it is safe inside src="..." / href="..."
_URL = re.compile(r"(?:/(?![/\\])|https://)[^\s\"'<>\\`]+")
_KEY = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
_ICON = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")

# Sidebar groups of the Settings dialog an extension page may join. Anything else
# falls back to DEFAULT_GROUP (a typo must not hide the page).
GROUPS = ("user", "system", "email", "automation", "customization", "integrations")
DEFAULT_GROUP = "customization"
DEFAULT_ICON = "puzzle"
# Pages without `roles` are for managers only; the page's own API still checks again.
DEFAULT_ROLES = ("Sales Manager", "System Manager")


def collect_settings_pages(hooks: list[str], roles: list[str] | set[str] | None) -> list[dict]:
	"""Collect the Settings pages that other apps register through ``crm_settings_pages``.

	Each hook is a dotted path to a ``callable() -> list[dict] | dict``. A page descriptor:

	``key``         required, ``[A-Za-z0-9_-]`` up to 64 chars, unique (the first one wins)
	``label``       required, already translated by the app (``_()``)
	``bundle_url``  required, a site-local path (``/assets/...``) or ``https://`` URL of the script
	``icon``        optional lucide icon name (default ``puzzle``)
	``group``       optional, one of GROUPS (default ``customization``)
	``css_url``     optional stylesheet of the bundle
	``contract``    optional integer, the host contract version the bundle was built for (default 1)
	``roles``       optional list of roles allowed to see the page (default: Sales Manager, System Manager)

	``roles`` is only filtered here, the page's own API has to check permissions as well.
	The result lists the visible pages in hook order without ``roles``.

	This runs inside the CRM boot, so it must never raise: a hook that fails to import, raises
	or returns something else, and every descriptor that is not valid, is logged and skipped;
	the other pages stay.
	"""
	user_roles = set(roles or [])
	pages: list[dict] = []
	seen: set[str] = set()
	for path in hooks or []:
		try:
			result = frappe.get_attr(path)()
			if isinstance(result, dict):
				result = [result]
			if not isinstance(result, list | tuple):
				raise TypeError(f"{path} returned {type(result).__name__}, expected list or dict")
		except Exception:
			_log(f"CRM settings pages failed: {path}")
			continue

		for raw in result:
			try:
				page, allowed_roles = _validate(raw)
				if page["key"] in seen:
					raise ValueError(f"duplicate key {page['key']}")
				seen.add(page["key"])
			except Exception as error:
				_log(f"CRM settings page ignored: {path}", str(error))
				continue
			if user_roles.intersection(allowed_roles):
				pages.append(page)
	return pages


def _validate(raw) -> tuple[dict, list[str]]:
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

	group = raw.get("group")
	if group not in GROUPS:
		group = DEFAULT_GROUP

	page = {
		"key": key,
		"label": label.strip(),
		"icon": icon,
		"group": group,
		"bundle_url": bundle_url,
		"contract": contract,
	}
	css_url = raw.get("css_url")
	if isinstance(css_url, str) and _URL.fullmatch(css_url):
		page["css_url"] = css_url

	roles = raw.get("roles")
	if roles is None:
		roles = DEFAULT_ROLES
	if not isinstance(roles, list | tuple) or not all(isinstance(role, str) for role in roles):
		raise ValueError(f"invalid roles for {key}")
	return page, list(roles)


def _log(title: str, message: str | None = None):
	try:
		frappe.log_error(title=title[:140], message=message)
	except Exception:
		pass  # logging must not break the page load either
