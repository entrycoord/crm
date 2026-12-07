# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Server-side email draft: one half-written email on one lead or deal, private to its owner.

The contract shared with the Helpdesk fork is `docs/piszkozatok/email-draft-contract.md` of the combined dev repo
(same names, prefix `CRM`). The validation lives here (not only in the API), so a REST insert or update meets the
same rules as the composer.
"""

import frappe
from bs4 import BeautifulSoup
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, cstr
from frappe.utils.html_utils import sanitize_html

DRAFT = "CRM Email Draft"
SETTINGS = "FCRM Settings"
REFERENCE_DOCTYPES = ("CRM Lead", "CRM Deal")

MAX_DRAFTS_PER_RECORD = 20
MAX_CONTENT_BYTES = 2_000_000
MAX_ATTACHMENTS = 30
MAX_ADDRESS_CHARS = 10_000
MAX_SUBJECT_CHARS = 255
EMPTY_DRAFT_DAYS = 1
SNIPPET_CHARS = 200

SUBJECT_MODES = ("default", "thread", "custom", "new_thread")
SIGNATURE_MODES = ("default", "user", "account", "none")
SAVED_BY = ("Manual", "Auto")
AUTOSAVE_SECONDS = ("5", "10", "30", "60")

# a missing settings field (removed, or an older database) counts as its default: the feature is off
DEFAULT_SETTINGS = {
	"enable_email_drafts": 0,
	"email_draft_autosave": 1,
	"email_draft_autosave_seconds": 5,
	"email_draft_retention_days": 90,
	"email_draft_expiry_warning_days": 14,
}


def draft_settings() -> frappe._dict:
	"""The draft settings with defaults for every missing value. Read from the database each time (one query), so a
	changed setting counts at once."""
	stored = frappe.db.get_singles_dict(SETTINGS) or {}
	values = frappe._dict()
	for fieldname, default in DEFAULT_SETTINGS.items():
		raw = stored.get(fieldname)
		values[fieldname] = default if raw in (None, "") else cint(raw)
	return values


def drafts_enabled() -> bool:
	return bool(draft_settings().enable_email_drafts)


def notify_recipients_of_settings() -> tuple[list[str], list[str]]:
	"""(roles, users) named in the settings to get the cleanup summary."""
	found = []
	for parentfield, doctype, column in (
		("email_draft_notify_roles", "CRM Email Draft Notify Role", "role"),
		("email_draft_notify_users", "CRM Email Draft Notify User", "user"),
	):
		found.append(
			frappe.get_all(
				doctype,
				filters={"parent": SETTINGS, "parenttype": SETTINGS, "parentfield": parentfield},
				pluck=column,
			)
		)
	return found[0], found[1]


class CRMEmailDraft(Document):
	# begin: auto-generated types
	# This code is auto-generated. Do not modify anything in this block.

	from typing import TYPE_CHECKING

	if TYPE_CHECKING:
		from frappe.types import DF

		from crm.fcrm.doctype.crm_email_draft_attachment.crm_email_draft_attachment import (
			CRMEmailDraftAttachment,
		)

		attachments: DF.Table[CRMEmailDraftAttachment]
		bcc: DF.SmallText | None
		cc: DF.SmallText | None
		content: DF.LongText | None
		email_template: DF.Data | None
		expiry_warned_on: DF.Datetime | None
		in_reply_to: DF.Data | None
		last_edit_source: DF.Data | None
		recipients: DF.SmallText | None
		reference_doctype: DF.Link
		reference_name: DF.Data
		retention_reset_on: DF.Datetime | None
		saved_by: DF.Literal["Manual", "Auto"]
		sender: DF.Data | None
		signature_mode: DF.Literal["default", "user", "account", "none"]
		subject: DF.Data | None
		subject_mode: DF.Literal["default", "thread", "custom", "new_thread"]
	# end: auto-generated types

	# A draft comes and goes with every email that is sent: no "Deleted" feed entry for each of them
	no_feed_on_delete = True

	def validate(self):
		if not drafts_enabled():
			frappe.throw(_("Email drafts are switched off."), frappe.ValidationError)
		self.validate_reference()
		self.validate_limits()
		self.normalize_choices()
		self.content = sanitize_html(self.content or "", always_sanitize=True)
		self.validate_size()
		self.validate_attachments()
		if self.is_new():
			self.validate_draft_count()

	def validate_reference(self):
		if self.reference_doctype not in REFERENCE_DOCTYPES:
			frappe.throw(_("Drafts can only belong to a lead or a deal."), frappe.ValidationError)
		if not self.reference_name or not frappe.db.exists(self.reference_doctype, self.reference_name):
			frappe.throw(
				_("{0} {1} does not exist.").format(self.reference_doctype, self.reference_name),
				frappe.DoesNotExistError,
			)

	def validate_limits(self):
		if len(cstr(self.subject)) > MAX_SUBJECT_CHARS:
			frappe.throw(
				_("The subject is longer than {0} characters.").format(MAX_SUBJECT_CHARS),
				frappe.ValidationError,
			)
		for fieldname, label in (("recipients", _("To")), ("cc", _("CC")), ("bcc", _("BCC"))):
			value = cstr(self.get(fieldname)).strip()
			if len(value) > MAX_ADDRESS_CHARS:
				frappe.throw(
					_("{0} is longer than {1} characters.").format(label, MAX_ADDRESS_CHARS),
					frappe.ValidationError,
				)
			self.set(fieldname, value)

	def normalize_choices(self):
		if self.subject_mode not in SUBJECT_MODES:
			self.subject_mode = "default"
		if self.signature_mode not in SIGNATURE_MODES:
			self.signature_mode = "default"
		if self.saved_by not in SAVED_BY:
			self.saved_by = "Manual"

	def validate_size(self):
		if len(cstr(self.content).encode()) > MAX_CONTENT_BYTES:
			frappe.throw(
				_(
					"The draft is too large ({0} MB at most). Remove a large image or part of the quote."
				).format(MAX_CONTENT_BYTES // 1_000_000),
				frappe.ValidationError,
			)

	def validate_attachments(self):
		if len(self.attachments) > MAX_ATTACHMENTS:
			frappe.throw(
				_("A draft can hold {0} attachments at most.").format(MAX_ATTACHMENTS),
				frappe.ValidationError,
			)
		kept = []
		for row in self.attachments:
			# the File record decides name, URL and visibility, never the client
			file = (
				frappe.db.get_value(
					"File",
					row.file,
					[
						"name",
						"file_name",
						"file_url",
						"is_private",
						"owner",
						"attached_to_doctype",
						"attached_to_name",
					],
					as_dict=True,
				)
				if row.file
				else None
			)
			if not file:
				# a file deleted in the meantime: the draft keeps the text; `attachment_missing` is reported by the API
				self.flags.dropped_attachments = (self.flags.dropped_attachments or []) + [
					row.file_name or row.file
				]
				continue
			if not file_usable_by(file, self.reference_doctype, self.reference_name, frappe.session.user):
				frappe.throw(
					_("You may not use the file {0} in a draft.").format(file.file_name),
					frappe.PermissionError,
				)
			row.file_name = file.file_name
			row.file_url = file.file_url
			row.is_private = file.is_private
			kept.append(row)
		self.set("attachments", kept)

	def validate_draft_count(self):
		count = frappe.db.count(
			DRAFT,
			{
				"owner": frappe.session.user,
				"reference_doctype": self.reference_doctype,
				"reference_name": self.reference_name,
			},
		)
		if count >= MAX_DRAFTS_PER_RECORD:
			frappe.throw(
				_(
					"You already have {0} drafts on this record (the maximum). Delete one before saving another."
				).format(MAX_DRAFTS_PER_RECORD),
				frappe.ValidationError,
			)

	def before_insert(self):
		self.owner = frappe.session.user


def file_usable_by(file, reference_doctype: str, reference_name: str, user: str) -> bool:
	"""Own upload, or a file already attached to the record (which the user may read anyway)."""
	return file.owner == user or (
		file.attached_to_doctype == reference_doctype and file.attached_to_name == reference_name
	)


def visible_text(html: str | None) -> str:
	return " ".join(BeautifulSoup(cstr(html), "html.parser").get_text(" ").split())


def draft_is_empty(content: str | None, attachment_count: int = 0) -> bool:
	"""No visible text, no image and no attachment. The recipients and the subject are pre-filled by the composer,
	so they do not make a draft worth keeping."""
	if attachment_count:
		return False
	return not visible_text(content) and "<img" not in cstr(content)


def snippet_of(html: str | None) -> str:
	return visible_text(html)[:SNIPPET_CHARS]


def record_usable(reference_doctype: str | None, reference_name: str | None, user: str | None = None) -> bool:
	"""The user may read the record and send email on it (the same right core `make` needs)."""
	user = user or frappe.session.user
	if reference_doctype not in REFERENCE_DOCTYPES or not reference_name:
		return False
	if not frappe.db.exists(reference_doctype, reference_name):
		return False
	return bool(
		frappe.has_permission(reference_doctype, "read", reference_name, user=user)
		and frappe.has_permission(reference_doctype, "email", reference_name, user=user)
	)


def is_system_user(user: str) -> bool:
	return frappe.get_cached_value("User", user, "user_type") == "System User"


def has_permission(doc, ptype: str = "read", user: str | None = None, **kwargs) -> bool:
	"""Owner only (REST and Desk included). Deleting is also left to a System Manager, who cannot read a draft."""
	user = user or frappe.session.user
	owner = doc.owner or user
	if ptype == "delete":
		return owner == user or "System Manager" in frappe.get_roles(user)
	if owner != user or not is_system_user(user):
		return False
	return record_usable(doc.reference_doctype, doc.reference_name, user)


def permission_query(user: str | None = None, **kwargs) -> str:
	"""Second line behind DocPerm: list and report views show only the user's own drafts."""
	user = user or frappe.session.user
	if user == "Administrator":
		return ""
	return f"`tab{DRAFT}`.`owner` = {frappe.db.escape(user)}"
