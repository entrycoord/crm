# Copyright (c) 2022, Frappe Technologies Pvt. Ltd. and Contributors
# GNU GPLv3 License. See license.txt

import frappe
from frappe import _, get_installed_apps
from frappe.translate import (
	get_messages_for_boot,
	get_parent_language,
	get_translated_doctypes,
	get_user_translations,
)
from frappe.utils import cint, get_system_timezone

from crm.automation.events import HAS_AUTOMATION_ENGINE
from crm.telemetry import capture
from crm.utils.boot_extensions import collect_boot_extensions
from crm.utils.converted_leads import converted_leads_shown
from crm.utils.head_stylesheets import collect_head_scripts, collect_head_stylesheets
from crm.utils.record_tabs import collect_record_tabs
from crm.utils.record_title import get_title_field_chains
from crm.utils.settings_pages import collect_settings_access, collect_settings_pages
from crm.utils.sidebar_items import collect_sidebar_items

no_cache = 1


def get_context():
	from crm.api import check_app_permission

	if not check_app_permission():
		frappe.throw(_("You do not have permission to access CRM"), frappe.PermissionError)

	redirect_to_set_password()
	# Upstream seeds demo users and records here while the guided setup is pending. This build creates
	# no demo data on its own; a System Manager can still do it with "Restore Demo Data" in FCRM Settings.

	frappe.db.commit()  # page renders are GET, not auto-committed  # nosemgrep
	context = frappe._dict()
	context.boot = get_boot()
	# Other apps add stylesheets (e.g. a theme) through the `crm_head_stylesheets`
	# hook; crm.html renders them after the CRM's own CSS.
	context.head_stylesheets = collect_head_stylesheets(frappe.get_hooks("crm_head_stylesheets"))
	# Other apps add deferred scripts (e.g. an analytics loader) through the
	# `crm_head_scripts` hook; crm.html renders them at the end of <head>.
	context.head_scripts = collect_head_scripts(frappe.get_hooks("crm_head_scripts"))
	if frappe.session.user != "Guest":
		capture("active_site", "crm")
	return context


def redirect_to_set_password():
	"""Send users who have no password of their own to the set password page.

	A site owner who arrives on a session handed over by an external
	dashboard never sets a password, so they cannot get back in once it
	expires. Invited users are already routed here by `accept_invitation`; this
	covers everyone else, on the same page.
	"""
	from frappe.core.doctype.user.user import needs_password_setup

	if not needs_password_setup() or will_see_guided_setup():
		return

	user = frappe.get_doc("User", frappe.session.user)
	link = user._reset_password()

	# this is a GET request, which is rolled back unless a commit is requested
	frappe.local.flags.commit = True

	frappe.local.flags.redirect_location = link

	# 302, not the 301 default: v16+ lets the browser cache a permanent redirect,
	# which would keep sending the user to a spent key long after they set a
	# password. Set on the instance — v15's `Redirect` takes no constructor arg.
	redirect = frappe.Redirect()
	redirect.http_status_code = 302
	raise redirect


def will_see_guided_setup() -> bool:
	"""The guided setup asks for the password itself, so the redirect is skipped."""
	if "System Manager" not in frappe.get_roles():
		return False
	return not frappe.db.get_single_value("FCRM Settings", "setup_completed")


@frappe.whitelist(methods=["POST"], allow_guest=True)  # nosemgrep: guest-whitelisted-method
def get_context_for_dev():
	if not frappe.conf.developer_mode:
		frappe.throw(_("This method is only meant for developer mode"))
	return get_boot()


def get_boot():
	from frappe.core.doctype.user.user import needs_password_setup

	boot = frappe._dict(
		{
			"frappe_version": frappe.__version__,
			"has_automation_engine": HAS_AUTOMATION_ENGINE,
			"default_route": get_default_route(),
			"site_name": frappe.local.site,
			"socketio_port": frappe.conf.socketio_port,
			"read_only_mode": frappe.flags.read_only,
			"csrf_token": frappe.sessions.get_csrf_token(),
			"setup_complete": cint(frappe.get_system_settings("setup_complete")),
			"sysdefaults": frappe.defaults.get_defaults(),
			"currency_formats": get_currency_formats(),
			"record_title_fields": get_title_field_chains(),
			"demo_data_created": frappe.db.get_default("crm_demo_data_created") == "1",
			"needs_password_setup": frappe.session.user != "Guest" and needs_password_setup(),
			"crm_setup_pending": will_see_guided_setup(),
			"translated_doctypes": get_translated_doctypes(),
			"translated_messages": get_crm_translations_for_boot(),
			"lang": frappe.local.lang,
			"timezone": {
				"system": get_system_timezone(),
				"user": frappe.db.get_value("User", frappe.session.user, "time_zone")
				or get_system_timezone(),
			},
			"state_options": get_state_options(),
			"is_insights_installed": is_insights_installed(),
		}
	)

	boot["settings_access"] = collect_settings_access()
	# FCRM Settings "converted_leads_in_list": does the lead list show converted leads
	boot["converted_leads_in_list"] = "Show" if converted_leads_shown() else "Hide"

	# Other apps contribute extra boot data (e.g. sidebar entries) through the
	# `crm_boot_extensions` hook; a broken extension is logged and skipped.
	extensions = collect_boot_extensions(frappe.get_hooks("crm_boot_extensions"))
	# Settings pages of other apps (`crm_settings_pages` hook), filtered by the user's permissions.
	# Without any page the key stays absent and the Settings dialog is exactly the stock one.
	settings_pages = collect_settings_pages(frappe.get_hooks("crm_settings_pages"), frappe.get_roles())
	if settings_pages:
		extensions["settings_pages"] = settings_pages
	# Extra tabs of the Lead and Deal pages (`crm_record_tabs` hook); absent without registrations.
	record_tabs = collect_record_tabs(frappe.get_hooks("crm_record_tabs"), frappe.get_roles())
	if record_tabs:
		extensions["record_tabs"] = record_tabs
	# Menu items of other apps (`crm_sidebar_items` hook); absent without registrations.
	sidebar_items = collect_sidebar_items(frappe.get_hooks("crm_sidebar_items"))
	if sidebar_items:
		extensions["sidebar_items"] = sidebar_items
	boot["extensions"] = {**(boot.get("extensions") or {}), **extensions}
	return boot


def get_currency_formats():
	"""Symbol, side and number format of every enabled Currency, as the Desk boot carries them,
	so the CRM prints money the way Desk does (`Ft 0,00`, not the ISO code `HUF 0,00`)."""
	return {
		row.name: {
			"symbol": row.symbol or "",
			"symbol_on_right": cint(row.symbol_on_right),
			"number_format": row.number_format or "",
		}
		for row in frappe.get_all(
			"Currency",
			filters={"enabled": 1},
			fields=["name", "symbol", "symbol_on_right", "number_format"],
		)
	}


def get_crm_translations_for_boot():
	# The request language may differ from the user's or site's language.
	# Hooks supply only their CRM-specific layer; never mutate Frappe's cache.
	messages = get_messages_for_boot().copy()
	layers = frappe.get_hooks("crm_boot_translation_layers")
	if not layers:
		return messages

	for hook in layers:
		messages.update(frappe.get_attr(hook)(frappe.local.lang))

	# Translation records edited on the site are the urgent-fix channel, so they
	# are re-applied after the app layer (parent language first, then the variant),
	# the same order frappe.translate.get_all_translations uses.
	lang = frappe.local.lang
	parent = get_parent_language(lang) if lang else None
	for code in (parent, lang):
		if code:
			try:
				messages.update(get_user_translations(code))
			except Exception:
				pass  # never break the page load over translations
	return messages


def get_state_options() -> dict[str, list[str]]:
	"""Country -> list of states, so the frontend can render a state dropdown.

	Sourced from India Compliance's own constant when that app is installed, so the
	options stay in sync with the desk. Returns an empty map (state field stays free
	text) on any failure.

	This runs inside ``get_boot``, so it must never raise — a failure here would break
	the whole CRM page load. ``get_installed_apps`` can return `[]` or raise in
	unauthenticated/boot contexts (notably on v15), so the lookup is wrapped defensively.
	"""
	try:
		if "india_compliance" not in get_installed_apps():
			return {}

		from india_compliance.gst_india.constants import INDIAN_STATES

		return {"India": list(INDIAN_STATES)}
	except Exception:
		# Degrade silently to free-text: this runs in boot, so the except branch
		# must not do anything that can itself raise (e.g. logging to a missing dir).
		return {}


def is_insights_installed() -> bool:
	"""Runs inside ``get_boot``, so it must never raise; see ``get_state_options``."""
	try:
		return "insights" in get_installed_apps()
	except Exception:
		return False


def get_default_route():
	return "/crm"
