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
# A "settings manager" is whoever may write the CRM settings. Pages that name neither `roles` nor
# `doctype` are for those users only; the page's own API still checks again.
SETTINGS_MANAGER_DOCTYPE = "FCRM Settings"

# Built-in pages of the Settings dialog -> the doctypes whose WRITE permission makes a user a manager
# of that page (any one of them is enough). It is the permission, not a role name, so a site that
# takes a right away (Custom DocPerm, client data) hides the page too. A page that is not listed
# here falls back to SETTINGS_MANAGER_DOCTYPE; PERSONAL_PAGES belong to the user and are always open.
PERSONAL_PAGES = ("Profile", "Preferences")
BUILT_IN_PAGE_DOCTYPES = {
	"Statuses": ("CRM Lead Status", "CRM Deal Status"),
	"Users": ("CRM Invitation",),
	"Invite User": ("CRM Invitation",),
	"Sales Hierarchy": ("CRM Invitation",),
	"SLA Policies": ("CRM Service Level Agreement",),
	"Forms": ("CRM Fields Layout",),
	"Enrichment": ("CRM Enrichment Settings",),
	"ERPNext": ("ERPNext CRM Settings",),
	"Lead Syncing": ("Lead Sync Source",),
	# the page edits System Settings (currency, number and date formats): who may not write that does not see it
	"Defaults": ("System Settings",),
	# the agent's own number: every telephony agent may write his own record
	"Telephony": ("CRM Telephony Agent",),
}
BUILT_IN_PAGES = (
	*PERSONAL_PAGES,
	"General",
	"Dashboard",
	"Defaults",
	"Brand",
	"Statuses",
	"Users",
	"Invite User",
	"Sales Hierarchy",
	"Accounts",
	"Templates",
	"Drafts",
	"Workflow Automations",
	"Assignment Rules",
	"SLA Policies",
	"Forms",
	"Enrichment",
	"Home Actions",
	"Telephony",
	"WhatsApp",
	"ERPNext",
	"Lead Syncing",
)


def may_write(doctypes) -> bool:
	"""True when the current user may write at least one of the doctypes. A doctype that does not
	exist (an app that is not installed) counts as "no"; this runs in the boot and must not raise."""
	if isinstance(doctypes, str):
		doctypes = (doctypes,)
	for doctype in doctypes:
		try:
			if frappe.has_permission(doctype, "write"):
				return True
		except Exception:
			_log(f"CRM settings access: {doctype} not checked")
	return False


def collect_settings_access() -> dict[str, bool]:
	"""Which built-in Settings pages the current user may see, by page key (``window.settings_access``).

	Users without manager rights see no Settings page except their own (``PERSONAL_PAGES``). The
	browser falls back to its role check for a key that is missing here. The APIs behind the pages
	check the permission again; this only decides what is shown.
	"""
	access = {}
	for key in BUILT_IN_PAGES:
		if key in PERSONAL_PAGES:
			access[key] = True
		else:
			access[key] = may_write(BUILT_IN_PAGE_DOCTYPES.get(key, (SETTINGS_MANAGER_DOCTYPE,)))
	return access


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
	``doctype``     optional doctype: the page is for users who may write it (the usual choice)
	``roles``       optional list of roles allowed to see the page (instead of ``doctype``)

	Without ``doctype`` and ``roles`` the page is for the settings managers (write permission on
	``FCRM Settings``); no role name is built in. ``roles``/``doctype`` are only filtered here, the
	page's own API has to check permissions as well.
	The result lists the visible pages in hook order without ``roles``.

	This runs inside the CRM boot, so it must never raise: a hook that fails to import, raises
	or returns something else, and every descriptor that is not valid, is logged and skipped;
	the other pages stay.
	"""
	user_roles = set(roles or [])
	manager = None  # settings manager, looked up once and only when a page needs it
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
				page, allowed_roles, doctype = _validate(raw)
				if page["key"] in seen:
					raise ValueError(f"duplicate key {page['key']}")
				seen.add(page["key"])
			except Exception as error:
				_log(f"CRM settings page ignored: {path}", str(error))
				continue
			if allowed_roles is not None:
				visible = bool(user_roles.intersection(allowed_roles))
			elif doctype:
				visible = may_write(doctype)
			else:
				manager = may_write(SETTINGS_MANAGER_DOCTYPE) if manager is None else manager
				visible = manager
			if visible:
				pages.append(page)
	return pages


def _validate(raw) -> tuple[dict, list[str] | None, str | None]:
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
	if roles is not None and (
		not isinstance(roles, list | tuple) or not all(isinstance(role, str) for role in roles)
	):
		raise ValueError(f"invalid roles for {key}")

	doctype = raw.get("doctype")
	if doctype is not None and (not isinstance(doctype, str) or not doctype.strip() or len(doctype) > 140):
		raise ValueError(f"invalid doctype for {key}")
	return page, (list(roles) if roles is not None else None), (doctype.strip() if doctype else None)


def _log(title: str, message: str | None = None):
	try:
		frappe.log_error(title=title[:140], message=message)
	except Exception:
		pass  # logging must not break the page load either
