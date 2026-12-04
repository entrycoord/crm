"""Email signature of a CRM email.

The reply composer no longer puts the signature into the message body. It shows a preview
(`get_signature_preview`) and the server adds the signature once when the email is saved (`sign_communication`).

Which signature is picked is asked from the apps that register the hook `email_signature_provider` (a list of
dotted paths to a function taking the keyword arguments of `resolve_signature`). The first provider that returns a
dict wins; `None` means "no opinion". Without a provider (or when none has an opinion) the fallback below applies:
the signature of the sender (`User.email_signature`), else the signature of the outgoing Email Account the mail goes
out from, when its `add_signature` is on. The signature is marked with `class="signature" data-email-signature="..."`,
so a provider that signs as well sees the marker and does not add a second one.
"""

import re
from collections.abc import Iterable

import frappe
from bs4 import BeautifulSoup
from frappe import _
from frappe.utils import cstr
from frappe.utils.html_utils import sanitize_html

MODES = ("default", "user", "account", "none")
MARKER_CLASS = "signature"
MARKER_ATTRIBUTE = "data-email-signature"
# The composer puts an empty paragraph with this class in front of the quoted email
QUOTE_SEPARATOR = re.compile(
	r'<p[^>]*class="[^"]*reply-to-content[^"]*"[^>]*>\s*</p>|<blockquote', re.IGNORECASE
)
TEXT_WINDOW = 200  # characters of slack after the signature text when looking for it at the end of the mail


def normalize_mode(mode: str | None) -> str:
	mode = cstr(mode).strip().lower()
	return mode if mode in MODES else "default"


def signature_result(html: str, source: str, label: str, warning: str | None = None) -> dict:
	return {"html": html, "source": source, "label": label, "warning": warning, "show_preview": True}


def provider_signature(**kwargs) -> dict | None:
	"""The answer of the first registered provider that has an opinion; None when there is none."""
	for path in frappe.get_hooks("email_signature_provider") or []:
		try:
			result = frappe.get_attr(path)(**kwargs)
		except Exception:
			frappe.log_error(title="email_signature_provider failed")
			continue
		if isinstance(result, dict):
			return result
	return None


def resolve_signature(**kwargs) -> dict:
	"""The signature a manual email gets now: a provider's answer, else the fallback."""
	return provider_signature(**kwargs) or core_like_fallback(**kwargs)


def core_like_fallback(
	email_account: str | None = None,
	mode: str | None = "default",
	user: str | None = None,
	sender: str | None = None,
	reference_doctype: str | None = None,
	**_unused,
) -> dict:
	"""Own signature, else the signature of the account the mail goes out from (when `add_signature` is on)."""
	mode = normalize_mode(mode)
	own = own_signature(user or frappe.session.user) if mode in ("default", "user") else ""
	if own:
		return signature_result(own, "user", _("Your signature"))
	if mode in ("default", "account"):
		name, account_signature = account_signature_of(email_account, sender, reference_doctype)
		if account_signature:
			return signature_result(
				account_signature, "account", _("Signature of Email Account {0}").format(name)
			)
	return signature_result("", "none", _("No signature"))


def own_signature(user: str | None) -> str:
	if not user or not frappe.db.exists("User", user):
		return ""
	return _visible(frappe.db.get_value("User", user, "email_signature"))


def account_signature_of(
	email_account: str | None, sender: str | None, reference_doctype: str | None
) -> tuple[str | None, str]:
	"""Name and signature of the account (only when `add_signature` is on): the chosen one, else the one the mail
	is sent from (the same lookup as the send)."""
	name = email_account or outgoing_account_name(sender, reference_doctype)
	if not name:
		return None, ""
	try:
		row = frappe.db.get_value(
			"Email Account", {"name": name, "add_signature": 1}, ["name", "signature"], as_dict=True
		)
	except Exception:
		# the Email Account has no signature fields (customised away): no account signature, the rest still works
		frappe.log_error(title="CRM email signature: could not read the Email Account signature")
		return None, ""
	return (row.name, _visible(row.signature)) if row else (None, "")


def outgoing_account_name(sender: str | None, reference_doctype: str | None) -> str | None:
	from frappe.email.doctype.email_account.email_account import EmailAccount

	try:
		account = EmailAccount.find_outgoing(match_by_email=sender, match_by_doctype=reference_doctype)
	except Exception:
		frappe.log_error(title="CRM email signature: could not find the outgoing Email Account")
		return None
	return account.name if account else None


def _visible(html: str | None) -> str:
	"""The HTML, or "" when it shows nothing (an empty editor leaves `<p></p>` behind)."""
	return cstr(html) if visible_text(html) or "<img" in cstr(html) else ""


def visible_text(html: str | None) -> str:
	return " ".join(BeautifulSoup(cstr(html), "html.parser").get_text(" ").split())


def is_signed(content: str | None, known_signatures: Iterable[str]) -> bool:
	"""True when the content has a marked signature (outside quoted mail) or ends with the words of a known one."""
	soup = BeautifulSoup(cstr(content), "html.parser")
	for quote in soup.find_all(
		lambda tag: tag.name == "blockquote" or "quote" in " ".join(tag.get("class") or []).lower()
	):
		if not quote.decomposed:
			quote.decompose()
	if soup.find(attrs={MARKER_ATTRIBUTE: True}) or soup.find(class_=MARKER_CLASS):
		return True
	text = " ".join(soup.get_text(" ").split())
	for signature in known_signatures:
		words = visible_text(signature)
		if words and words in text[-(len(words) + TEXT_WINDOW) :]:
			return True
	return False


def signature_mode_of(doc) -> str | None:
	"""The composer's choice (contract: l2-signature-contract.md section 3), None when nobody chose: not signed here."""
	for value in (
		doc.flags.get("email_signature_mode"),
		frappe.flags.get("email_signature_mode"),
		(frappe.form_dict or {}).get("signature_mode"),
	):
		if value:
			return normalize_mode(value)
	return None


def sign_communication(doc, method=None):
	"""`Communication.before_validate` of a new email: add the fallback signature once to an email the composer sent
	with a `signature_mode`. It runs after every `before_insert` (another app may still choose the sender or Email
	Account there). An app that registers `email_signature_provider` and has an opinion signs on its own, so nothing
	is added here. Never raises: a signature problem is logged and the email goes out as it is."""
	try:
		if (
			not doc.is_new()
			or doc.sent_or_received != "Sent"
			or doc.communication_medium != "Email"
			or doc.communication_type != "Communication"
			or not doc.content
		):
			return
		mode = signature_mode_of(doc)
		if (
			mode is None
			or (doc.flags.get("email_signature_context") or frappe.flags.get("email_signature_context"))
			== "automated"
		):
			return
		arguments = {
			"reference_doctype": doc.reference_doctype,
			"reference_name": doc.reference_name,
			"email_account": doc.get("email_account"),
			"email_template": doc.get("email_template"),
			"mode": mode,
			"sender": doc.sender,
			"context": "manual",
		}
		if provider_signature(**arguments) is not None:
			return
		signature = core_like_fallback(**arguments)
		doc.content = add_signature(doc.content, signature, own_signature(frappe.session.user))
	except Exception:
		frappe.log_error(title="CRM email signature not added")


def add_signature(content: str, signature: dict, own: str = "") -> str:
	"""`content` with the signature put before the quoted mail (or at the end), once."""
	html = cstr(signature.get("html"))
	if not html:
		return content
	head, quote_start = split_before_quote(content)
	if is_signed(head, [html, own]):
		return content
	source = signature.get("source") or "account"
	marked = f'<br><div class="{MARKER_CLASS}" {MARKER_ATTRIBUTE}="{source}">{html}</div>'
	return f"{head}{marked}{quote_start}"


def split_before_quote(content: str) -> tuple[str, str]:
	match = QUOTE_SEPARATOR.search(content)
	return (content[: match.start()], content[match.start() :]) if match else (content, "")


@frappe.whitelist()
def get_signature_preview(
	reference_doctype: str | None = None,
	reference_name: str | None = None,
	email_account: str | None = None,
	email_template: str | None = None,
	mode: str = "default",
	sender: str | None = None,
) -> dict:
	"""The signature the server adds to an email with these choices: {html, source, label, warning, show_preview}."""
	if reference_doctype and reference_name:
		frappe.has_permission(reference_doctype, "read", reference_name, throw=True)
	try:
		signature = resolve_signature(
			reference_doctype=reference_doctype,
			reference_name=reference_name,
			email_account=email_account,
			email_template=email_template,
			mode=normalize_mode(mode),
			sender=sender,
			context="manual",
		)
	except Exception:
		frappe.log_error(title="CRM email signature preview failed")
		signature = signature_result("", "none", _("No signature"))
	return {**signature, "html": sanitize_html(cstr(signature.get("html")), always_sanitize=True)}
