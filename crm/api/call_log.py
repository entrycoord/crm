import frappe

from crm.api.session import CRM_ALLOWED_ROLES, get_session_role_flags


def call_log_prefill_enabled() -> bool:
	"""FCRM Settings "prefill_call_log". A removed or unreadable switch means off: nothing is prefilled."""
	try:
		if not frappe.get_meta("FCRM Settings").has_field("prefill_call_log"):
			return False
		enabled = frappe.db.get_single_value("FCRM Settings", "prefill_call_log")
	except Exception:
		frappe.log_error(title="CRM: could not read FCRM Settings.prefill_call_log")
		return False
	# None: the default (on) is not stored yet
	return True if enabled is None else bool(int(enabled))


@frappe.whitelist()
def get_prefill_enabled():
	get_session_role_flags()
	return call_log_prefill_enabled()


@frappe.whitelist()
@frappe.validate_and_sanitize_search_inputs
def search_users(doctype, txt, searchfield, start, page_len, filters):
	"""Link-field search query for the people of a call log: enabled CRM users by name, email or phone.

	Used as the `query` of `frappe.desk.search.search_link`, so the rows are
	(user, phone) tuples. FCRM Settings "prefill_call_log" switches it on in the frontend.
	"""
	get_session_role_flags()

	crm_users = set(
		frappe.get_all(
			"Has Role",
			filters={"parenttype": "User", "role": ["in", CRM_ALLOWED_ROLES]},
			pluck="parent",
			distinct=True,
		)
	)
	crm_users.add("Administrator")

	txt = (txt or "").strip()
	or_filters = (
		[
			["User", "name", "like", f"%{txt}%"],
			["User", "full_name", "like", f"%{txt}%"],
			["User", "mobile_no", "like", f"%{txt}%"],
			["User", "phone", "like", f"%{txt}%"],
		]
		if txt
		else None
	)

	users = frappe.get_all(
		"User",
		filters={"enabled": 1, "name": ["in", list(crm_users)]},
		or_filters=or_filters,
		fields=["name", "full_name", "mobile_no", "phone"],
		order_by="full_name asc",
		limit_start=int(start or 0),
		limit_page_length=int(page_len or 10),
	)
	return [(u.name, u.mobile_no or u.phone or "") for u in users]
