import frappe

CRM_DOCTYPES = ("CRM Lead", "CRM Deal")


class CRMCommunication:
	"""Let FCRM Settings decide whether CRM emails list every recipient in the To header.

	Frappe always exposes the To list. With the setting off, each recipient sees only their own
	address. A missing setting (field removed, doctype not migrated yet) keeps Frappe's behaviour.
	"""

	def sendmail_input_dict(self, *args, **kwargs):
		out = super().sendmail_input_dict(*args, **kwargs)
		if out and self.reference_doctype in CRM_DOCTYPES and not expose_recipients_enabled():
			out["expose_recipients"] = None
		return out


def expose_recipients_enabled() -> bool:
	# the field is gone from the doctype (customised away): Frappe's own behaviour stays
	if not frappe.get_meta("FCRM Settings").has_field("expose_recipients"):
		return True
	try:
		value = frappe.db.get_single_value("FCRM Settings", "expose_recipients")
	except Exception:
		frappe.log_error(title="CRM: could not read FCRM Settings.expose_recipients")
		return True
	# None: the field is not on the doctype (yet), so Frappe's own behaviour stays
	return True if value is None else bool(int(value))


def thread_to_threadable(doc, method=None):
	"""Keep a reply threaded when the email it answers has no Message-ID.

	Frappe builds In-Reply-To from the Message-ID of the answered communication and drops the
	header without one. Point such a reply at the newest email of the record that has one.
	"""
	if (
		doc.reference_doctype not in CRM_DOCTYPES
		or doc.sent_or_received != "Sent"
		or doc.communication_medium != "Email"
		or not doc.in_reply_to
		or frappe.db.get_value("Communication", doc.in_reply_to, "message_id")
	):
		return

	from crm.api.email import find_thread_target

	target = find_thread_target(doc.reference_doctype, doc.reference_name)
	doc.in_reply_to = target.name if target else None
