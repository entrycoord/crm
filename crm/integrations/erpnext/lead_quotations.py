"""ERPNext quotations on a CRM Lead (the "Quotations belong to" setting of ERPNext CRM Settings).

Upstream the integration is Deal-only. With the setting on `Lead` or `Both` (same-site ERPNext only) the
Quotations tab, the Create Quotation button and the API also work on a Lead:

- a quotation of a Lead is a stock ERPNext Quotation with `quotation_to = "CRM Lead"`, `party_name` = the
  lead and the custom field `crm_lead` (the same shape as `crm_deal`); several quotations per lead, each can
  carry a free `crm_variant` label (the stock `amended_from` links a revision to the quotation it amends);
- converting the lead tags its quotations with the new deal (`crm_deal`) and may record the accepted one on
  the deal (`accepted_quotation` plus a price snapshot);
- nothing here changes ERPNext: two small hooks cover what it does not know about a CRM Lead (the customer
  name of a quotation and `get_party_details`, which fails with an SQL error for an unknown party type).

Failure policy: a missing ERPNext, a switched-off integration or a missing permission hides the tab and the
button; a missing `crm_lead` field is reported (`problem`), never a crash; a failed carry-over never blocks
the conversion (error log, a comment on the deal and a message to the user).
"""

from urllib.parse import quote, urlencode

import frappe
from frappe import _
from frappe.desk.doctype.notification_log.notification_log import enqueue_create_notification
from frappe.translate import get_user_lang
from frappe.utils import escape_html
from frappe.utils.user import get_users_with_role

SCOPE_DEAL = "Deal"
SCOPE_LEAD = "Lead"
SCOPE_BOTH = "Both"
SCOPES = (SCOPE_DEAL, SCOPE_LEAD, SCOPE_BOTH)

LEAD = "CRM Lead"
DEAL = "CRM Deal"

# a quotation in one of these is still a live offer: the ones the carry-over may pick as the accepted one
LIVE_STATUSES = ("Open", "Partially Ordered", "Ordered")

PROBLEM_NO_LEAD_FIELD = "no_lead_field"
PROBLEM_NO_DEAL_FIELD = "no_deal_field"

ACCEPTED_FIELDS = ("accepted_quotation", "accepted_quotation_total", "accepted_quotation_currency")


def get_settings():
	return frappe.get_single("ERPNext CRM Settings")


def quotation_scope(settings=None) -> str:
	"""Where quotations belong: Deal (the original behaviour, also when the integration is off), Lead or Both."""
	settings = settings or get_settings()
	scope = settings.get("quotation_parent")
	if not settings.enabled or settings.is_erpnext_in_different_site or scope not in SCOPES:
		return SCOPE_DEAL
	return scope


def scope_includes_lead(settings=None) -> bool:
	return quotation_scope(settings) in (SCOPE_LEAD, SCOPE_BOTH)


def scope_includes_deal(settings=None) -> bool:
	return quotation_scope(settings) in (SCOPE_DEAL, SCOPE_BOTH)


def has_quotation_field(fieldname: str) -> bool:
	if not frappe.db.exists("DocType", "Quotation"):
		return False
	return bool(frappe.get_meta("Quotation").has_field(fieldname))


def deal_has_field(fieldname: str) -> bool:
	return bool(frappe.get_meta(DEAL).has_field(fieldname))


def lead_quotations_ready() -> bool:
	"""The lead side of the integration works: scope includes Lead and the `crm_lead` field exists."""
	return scope_includes_lead() and has_quotation_field("crm_lead")


# ---------------------------------------------------------------------------
# What the ERPNext CRM Settings screen creates for the Lead side
# ---------------------------------------------------------------------------


def lead_custom_fields() -> dict:
	"""Custom Fields the Lead side needs (created when the setting includes Lead; same-site ERPNext only)."""
	fields = {}
	if frappe.db.exists("DocType", "Quotation"):
		fields["Quotation"] = [
			{
				"fieldname": "crm_lead",
				"fieldtype": "Data",
				"label": "CRM Lead",
				"read_only": 1,
				"insert_after": "crm_deal",
			},
			{
				"fieldname": "crm_variant",
				"fieldtype": "Data",
				"label": "Variant",
				"description": "Tells quotations of the same request apart, for example the product variant.",
				"insert_after": "crm_lead",
			},
		]
		fields[DEAL] = [
			{
				"fieldname": "accepted_quotation",
				"fieldtype": "Link",
				"label": "Accepted Quotation",
				"options": "Quotation",
				"read_only": 1,
				"no_copy": 1,
				"insert_after": "lead_name",
			},
			{
				"fieldname": "accepted_quotation_total",
				"fieldtype": "Currency",
				"label": "Accepted Quotation Total",
				"options": "accepted_quotation_currency",
				"read_only": 1,
				"no_copy": 1,
				"insert_after": "accepted_quotation",
			},
			{
				"fieldname": "accepted_quotation_currency",
				"fieldtype": "Link",
				"label": "Accepted Quotation Currency",
				"options": "Currency",
				"read_only": 1,
				"no_copy": 1,
				"insert_after": "accepted_quotation_total",
			},
		]
	return fields


def quotation_to_link_filter_value(settings=None) -> str:
	"""The list of party types the Quotation form offers; CRM Lead is only in it when leads can be quoted."""
	party_types = ["Customer", "Lead", "Prospect", "CRM Deal"]
	if scope_includes_lead(settings):
		party_types.append(LEAD)
	return frappe.as_json([["DocType", "name", "in", party_types]], indent=None)


# ---------------------------------------------------------------------------
# Gates: who sees the tab and the button
# ---------------------------------------------------------------------------


def _quotation_permission(ptype: str) -> bool:
	return bool(frappe.db.exists("DocType", "Quotation") and frappe.has_permission("Quotation", ptype=ptype))


def get_quotation_gates() -> dict:
	"""What the Lead and Deal pages show of the quotation integration.

	`view`: the Quotations tab. `create`: the Create Quotation button. `problem` explains a half-set-up
	integration so that the tab can say so instead of staying silently empty.
	"""
	settings = get_settings()
	gates = {
		LEAD: {"view": False, "create": False, "problem": None},
		DEAL: {"view": False, "create": False, "problem": None},
	}
	if not settings.enabled:
		return gates
	same_site = not settings.is_erpnext_in_different_site
	can_read = True if not same_site else _quotation_permission("read")
	can_create = True if not same_site else _quotation_permission("create")
	scope = quotation_scope(settings)
	# the deal tab stays on in every scope: with `Lead` it lists the quotations of the deal's lead, read only
	gates[DEAL]["view"] = can_read
	gates[DEAL]["create"] = can_create and scope in (SCOPE_DEAL, SCOPE_BOTH)
	if scope in (SCOPE_LEAD, SCOPE_BOTH):
		gates[LEAD]["view"] = can_read
		if has_quotation_field("crm_lead"):
			gates[LEAD]["create"] = can_create
		else:
			gates[LEAD]["problem"] = PROBLEM_NO_LEAD_FIELD
	return gates


def gate_for(doctype: str, action: str) -> bool:
	return bool(get_quotation_gates().get(doctype, {}).get(action))


# ---------------------------------------------------------------------------
# Listing
# ---------------------------------------------------------------------------

LIST_FIELDS = ["name", "status", "grand_total", "currency", "transaction_date", "valid_till", "docstatus"]


def _list_fields() -> list[str]:
	fields = list(LIST_FIELDS)
	for optional in ("crm_variant", "amended_from", "crm_lead", "crm_deal"):
		if has_quotation_field(optional):
			fields.append(optional)
	return fields


def _deal_lead(deal: str) -> str | None:
	return frappe.db.get_value(DEAL, deal, "lead")


def _accepted_quotation_of(doctype: str, name: str) -> str | None:
	"""The accepted quotation recorded on the deal (or, for a lead, on the deal it was converted into)."""
	if not deal_has_field("accepted_quotation"):
		return None
	deal = name if doctype == DEAL else frappe.db.get_value(DEAL, {"lead": name}, "name")
	return frappe.db.get_value(DEAL, deal, "accepted_quotation") if deal else None


def get_record_quotations(doctype: str, name: str) -> list[dict]:
	"""Same-site quotations of a Lead (`crm_lead`) or of a Deal (`crm_deal` plus those of the deal's lead).

	Needs read permission on the record and on ERPNext Quotation (`get_list`: per-document permissions
	apply). Every row says whether the deal accepted it (`accepted`) and the stored link of the deal that
	carried it over (`from_lead`: it is still tagged with the lead only).
	"""
	if doctype not in (LEAD, DEAL) or not isinstance(name, str):
		frappe.throw(_("Invalid record"), frappe.ValidationError)
	if not frappe.has_permission(doctype, doc=name):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	gates = get_quotation_gates()[doctype]
	if not gates["view"] or gates["problem"]:
		return []

	filters = {"crm_lead": name} if doctype == LEAD else {"crm_deal": name}
	or_filters = None
	if doctype == DEAL and scope_includes_lead() and has_quotation_field("crm_lead"):
		lead = _deal_lead(name)
		if lead:
			or_filters = {"crm_deal": name, "crm_lead": lead}
			filters = None
	rows = frappe.get_list(
		"Quotation",
		filters=filters,
		or_filters=or_filters,
		fields=_list_fields(),
		order_by="modified desc",
		limit_page_length=0,
	)
	accepted = _accepted_quotation_of(doctype, name)
	for row in rows:
		row["url"] = frappe.utils.get_url_to_form("Quotation", row["name"])
		row["accepted"] = bool(accepted and row["name"] == accepted)
		row["from_lead"] = bool(doctype == DEAL and not row.get("crm_deal"))
	return rows


# ---------------------------------------------------------------------------
# Hooks on the ERPNext Quotation
# ---------------------------------------------------------------------------


def set_lead_quotation_party(doc, method=None):
	"""Quotation `validate`: ERPNext fills `customer_name` for a Customer, Lead, Prospect or CRM Deal only.

	For `quotation_to = "CRM Lead"` the customer name is the lead's organization (or its name), and the
	`crm_lead` link is kept equal to the party so a quotation made in the ERPNext form is listed on the lead.
	A lead that vanished leaves the quotation as it is (ERPNext's own link validation reports it).
	"""
	if doc.get("quotation_to") != LEAD or not doc.get("party_name"):
		return
	if has_quotation_field("crm_lead") and not doc.get("crm_lead"):
		doc.crm_lead = doc.party_name
	if doc.get("customer_name"):
		return
	values = frappe.db.get_value(LEAD, doc.party_name, ["organization", "lead_name"], as_dict=True)
	if values:
		doc.customer_name = values.organization or values.lead_name


def notify_quotation_change(doc, method=None):
	"""Realtime for an open Lead / Deal page: its Quotations tab reloads (same-site)."""
	payload = {key: doc.get(key) for key in ("crm_deal", "crm_lead") if doc.get(key)}
	if not payload:
		return
	for key, doctype in (("crm_deal", DEAL), ("crm_lead", LEAD)):
		if payload.get(key):
			frappe.publish_realtime(
				"crm_quotation_update", payload, doctype=doctype, docname=payload[key], after_commit=True
			)


@frappe.whitelist()
def get_party_details(
	party=None,
	account=None,
	party_type="Customer",
	company=None,
	posting_date=None,
	bill_date=None,
	price_list=None,
	currency=None,
	doctype=None,
	ignore_permissions=False,
	fetch_payment_terms_template=True,
	party_address=None,
	company_address=None,
	shipping_address=None,
	dispatch_address=None,
	pos_profile=None,
):
	"""`erpnext.accounts.party.get_party_details`, which the Quotation form calls when the party is chosen.

	ERPNext knows a CRM Deal there but not a CRM Lead: it looks the party up in the Tax Rule table by a
	column named after the party type and fails with an SQL error. For a lead this answers with the few
	values the form needs (the same shape ERPNext returns for a deal); everything else is passed on
	unchanged. Registered through `override_whitelisted_methods`.
	"""
	from erpnext.accounts.party import get_party_details as erpnext_get_party_details

	if party_type != LEAD or not party:
		return erpnext_get_party_details(
			party,
			account,
			party_type,
			company,
			posting_date,
			bill_date,
			price_list,
			currency,
			doctype,
			ignore_permissions,
			fetch_payment_terms_template,
			party_address,
			company_address,
			shipping_address,
			dispatch_address,
			pos_profile,
		)

	from erpnext.accounts.party import get_company_currency

	# `ignore_permissions` is a client-supplied argument of a whitelisted method: ERPNext's own version
	# hard-codes False, so this one never honours it either
	frappe.has_permission(LEAD, "read", party, throw=True)
	lead = (
		frappe.db.get_value(LEAD, party, ["lead_name", "email", "mobile_no", "phone"], as_dict=True)
		or frappe._dict()
	)
	return frappe._dict(
		{
			"crm lead": party,
			"tax_category": "",
			"contact_display": lead.lead_name,
			"contact_email": lead.email,
			"contact_mobile": lead.mobile_no,
			"contact_phone": lead.phone,
			"currency": currency or (get_company_currency(company) if company else None),
		}
	)


# ---------------------------------------------------------------------------
# Creating a quotation from a lead
# ---------------------------------------------------------------------------


def get_lead_quotation_url(crm_lead: str) -> str:
	"""The ERPNext new-Quotation URL for a lead, with the party and the CRM link filled in."""
	settings = get_settings()
	if not lead_quotations_ready():
		frappe.throw(_("Quotations on leads are not switched on"))
	if not frappe.has_permission(LEAD, "read", crm_lead):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	params = {
		"quotation_to": LEAD,
		"crm_lead": crm_lead,
		"party_name": crm_lead,
		"company": settings.erpnext_company,
	}
	query_string = urlencode(
		{key: value for key, value in params.items() if value is not None}, quote_via=quote
	)
	return f"{frappe.utils.get_url_to_list('Quotation')}/new?{query_string}"


def prefill_items_from_products(doctype: str, name: str) -> list[dict]:
	"""The quotation lines of a record's product table (Lead and Deal share the same child table)."""
	if not frappe.db.exists(doctype, name) or not frappe.has_permission(doctype, doc=name):
		return []
	doc = frappe.get_doc(doctype, name)
	items = []
	for row in doc.get("products") or []:
		item_code = frappe.db.get_value("CRM Product", row.product_code, "erpnext_item_code")
		if not item_code:
			continue
		items.append(
			{
				"item_code": item_code,
				"qty": row.qty or 1,
				"price_list_rate": row.rate or 0,
				"discount_percentage": row.discount_percentage or 0,
			}
		)
	return items


# ---------------------------------------------------------------------------
# Converting the lead: the quotations follow, the accepted one is recorded
# ---------------------------------------------------------------------------


def lead_quotations(lead: str, fields: list[str] | None = None) -> list[dict]:
	return frappe.get_all(
		"Quotation",
		filters={"crm_lead": lead},
		fields=fields or ["name", "status", "docstatus", "grand_total", "currency", "crm_deal"],
		order_by="creation asc",
	)


def get_accepted_candidates(lead: str) -> list[str]:
	"""Submitted quotations of the lead that are still a live offer: what the conversion may pick from."""
	if not lead_quotations_ready():
		return []
	return [
		row.name
		for row in lead_quotations(lead)
		if row.docstatus == 1 and row.status in LIVE_STATUSES and not row.crm_deal
	]


def check_accepted_quotation(lead: str, requested: str | None) -> str | None:
	"""The quotation the user chose as the accepted one; it has to belong to the lead and not be cancelled.

	Raised before anything is created, so a wrong pick stops the conversion with a clear message.
	"""
	if not requested:
		return None
	if not lead_quotations_ready() or not deal_has_field("accepted_quotation"):
		frappe.throw(_("Quotations on leads are not switched on"), frappe.ValidationError)
	row = frappe.db.get_value(
		"Quotation", requested, ["crm_lead", "docstatus", "crm_deal", "status"], as_dict=True
	)
	if not row or row.crm_lead != lead:
		frappe.throw(
			_("Quotation {0} does not belong to lead {1}").format(requested, lead), frappe.ValidationError
		)
	if row.docstatus != 1 or row.status not in LIVE_STATUSES:
		frappe.throw(
			_("Quotation {0} is not submitted or no longer open and cannot be the accepted one").format(
				requested
			),
			frappe.ValidationError,
		)
	if row.crm_deal:
		frappe.throw(
			_("Quotation {0} already belongs to deal {1}").format(requested, row.crm_deal),
			frappe.ValidationError,
		)
	return requested


def carry_quotations_to_deal(lead: str, deal: str, requested: str | None = None) -> dict | None:
	"""Tag the lead's quotations with the new deal and record the accepted one (all or nothing).

	The accepted quotation is the one asked for (`requested`, validated earlier) or, when there is exactly
	one live submitted quotation, that one. Never raises: a failure rolls the carry-over back, goes to the
	Error Log, to a comment on the deal and to the user's screen, and the conversion carries on (the deal
	tab then falls back to listing the lead's quotations).
	"""
	if not lead_quotations_ready():
		return None
	savepoint = "crm_carry_quotations"
	try:
		frappe.db.savepoint(savepoint)
		quotations = [row for row in lead_quotations(lead) if not row.crm_deal]
		accepted = requested or _single(get_accepted_candidates(lead))
		for row in quotations:
			frappe.db.set_value("Quotation", row.name, "crm_deal", deal, update_modified=False)
		snapshot = _record_accepted(deal, accepted) if accepted else None
		return {"tagged": [row.name for row in quotations], "accepted": accepted, "snapshot": snapshot}
	except Exception as error:
		frappe.db.rollback(save_point=savepoint)
		_report_carry_failure(lead, deal, error)
		return None


def _single(values: list):
	return values[0] if len(values) == 1 else None


def _record_accepted(deal: str, quotation: str) -> dict | None:
	if not deal_has_field("accepted_quotation"):
		frappe.throw(_("The Accepted Quotation field of the deal is missing"))
	total, currency = frappe.db.get_value("Quotation", quotation, ["grand_total", "currency"])
	values = {"accepted_quotation": quotation}
	if deal_has_field("accepted_quotation_total"):
		values["accepted_quotation_total"] = total
	if deal_has_field("accepted_quotation_currency"):
		values["accepted_quotation_currency"] = currency
	frappe.db.set_value(DEAL, deal, values, update_modified=False)
	return values


def _report_carry_failure(lead: str, deal: str, error: Exception):
	frappe.log_error(
		frappe.get_traceback(), f"Quotations of lead {lead} could not be carried over to deal {deal}"
	)
	reason = str(error) or type(error).__name__
	message = _("The quotations of lead {0} could not be carried over to deal {1}: {2}").format(
		lead, deal, reason
	)
	try:
		frappe.get_doc(DEAL, deal).add_comment("Info", message)
	except Exception:
		frappe.log_error(
			frappe.get_traceback(), "Could not comment on the deal about the quotation carry-over"
		)
	frappe.msgprint(message, title=_("Quotations not carried over"), indicator="orange")
	_notify_carry_failure(lead, deal, reason)


def carry_failure_recipients() -> list[str]:
	"""Enabled users named in the ERPNext CRM Settings (directly or through a role) to be told about a failed
	carry-over. Nobody is named by default: the failure then stays in the Error Log, the deal comment and the
	converting user's screen. No role name is built in."""
	settings = get_settings()
	users = {row.user for row in settings.get("quotation_carry_notify_users") or [] if row.user}
	for row in settings.get("quotation_carry_notify_roles") or []:
		if row.role:
			users.update(get_users_with_role(row.role))
	if not users:
		return []
	return sorted(frappe.get_all("User", {"name": ["in", list(users)], "enabled": 1}, pluck="name"))


def _notify_carry_failure(lead: str, deal: str, reason: str):
	"""Tell the people named in the settings, in their own language. Never raises: a broken notification must
	not turn a finished conversion into an error."""
	try:
		recipients = carry_failure_recipients()
		by_language: dict[str, list[str]] = {}
		for user in recipients:
			by_language.setdefault(get_user_lang(user), []).append(user)
		for lang, users in by_language.items():
			previous = getattr(frappe.local, "lang", "en")
			frappe.local.lang = lang
			try:
				message = {
					"type": "Alert",
					"subject": _("The quotations of lead {0} were not carried over to deal {1}").format(
						lead, deal
					),
					"email_content": escape_html(reason),
					"document_type": DEAL,
					"document_name": deal,
				}
			finally:
				frappe.local.lang = previous
			enqueue_create_notification(users, message)
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Could not notify about the quotation carry-over failure")
