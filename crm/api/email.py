import frappe
from frappe import _
from frappe.utils import get_datetime, now_datetime


@frappe.whitelist()
def cancel_scheduled_email(name: str):
	"""Delete a scheduled email before it goes out and return it as a draft to edit."""
	communication, queues = get_scheduled_email(name)

	file_urls = frappe.get_all(
		"File",
		filters={"attached_to_doctype": "Communication", "attached_to_name": name},
		pluck="file_url",
	)
	attachments = (
		frappe.get_all(
			"File",
			filters={
				"attached_to_doctype": communication.reference_doctype,
				"attached_to_name": communication.reference_name,
				"file_url": ["in", file_urls],
			},
			fields=["name", "file_name", "file_url"],
		)
		if file_urls
		else []
	)

	for queue in queues:
		frappe.delete_doc("Email Queue", queue, ignore_permissions=True, ignore_on_trash=True)
	communication.delete(ignore_permissions=True)

	return {
		"subject": communication.subject,
		"content": communication.content,
		"sender": communication.sender,
		"recipients": communication.recipients,
		"cc": communication.cc,
		"bcc": communication.bcc,
		"in_reply_to": communication.in_reply_to,
		"attachments": attachments,
	}


@frappe.whitelist()
def get_own_email_addresses():
	"""Addresses of every Email Account of the site (shared mailboxes included), so that reply-all can leave them out
	of the recipients: a mail to ourselves would come back as a new incoming mail. Empty when the lookup fails."""
	try:
		return [a for a in frappe.get_all("Email Account", pluck="email_id") if a]
	except Exception:
		frappe.log_error(title="CRM: could not list the Email Account addresses")
		return []


@frappe.whitelist()
def get_thread_target(doctype: str, name: str):
	"""The email a new message on this record continues: its name and subject, or None without a thread."""
	if doctype not in ("CRM Lead", "CRM Deal"):
		frappe.throw(_("Not permitted"), frappe.PermissionError)
	frappe.has_permission(doctype, "read", name, throw=True)

	target = find_thread_target(doctype, name)
	return {"name": target.name, "subject": target.subject} if target else None


def find_thread_target(doctype: str, name: str):
	"""Newest sent or received email of the record that can be replied to.

	Frappe builds In-Reply-To from the Message-ID, so only an email with one can anchor a thread.
	A deal also continues the thread of the lead it was converted from.
	"""
	references = [(doctype, name)]
	if doctype == "CRM Deal":
		lead = frappe.db.get_value("CRM Deal", name, "lead")
		# a user can have access to the deal but not the lead it came from
		if lead and frappe.has_permission("CRM Lead", "read", lead):
			references.append(("CRM Lead", lead))

	candidates = []
	for reference_doctype, reference_name in references:
		candidates += frappe.get_all(
			"Communication",
			filters={
				"reference_doctype": reference_doctype,
				"reference_name": reference_name,
				"communication_type": "Communication",
				"communication_medium": "Email",
				"message_id": ["is", "set"],
			},
			fields=["name", "subject", "communication_date", "creation", "delivery_status"],
			order_by="communication_date desc, creation desc",
			limit=10,
		)

	# a scheduled email has not gone out yet, so nobody can answer it
	candidates = [c for c in candidates if c.delivery_status != "Scheduled"]
	candidates.sort(key=lambda c: get_datetime(c.communication_date or c.creation), reverse=True)
	return candidates[0] if candidates else None


@frappe.whitelist()
def send_scheduled_email_now(name: str):
	"""Send a scheduled email right away instead of at its scheduled time."""
	communication, queues = get_scheduled_email(name)

	communication.db_set(
		{"send_after": None, "delivery_status": "Sending", "communication_date": now_datetime()}
	)
	for queue in queues:
		frappe.db.set_value("Email Queue", queue, "send_after", None)
		# Same as sending with `now`; if it can't go out here, the queue retries it
		frappe.get_doc("Email Queue", queue).send()


def stamp_send_time(doc, method=None):
	"""Date a scheduled email by when it went out, not when it was written."""
	if doc.delivery_status != "Sent" or not doc.send_after:
		return
	# Already stamped: the send happens after send_after, so the date has moved past it
	if get_datetime(doc.communication_date) >= get_datetime(doc.send_after):
		return
	frappe.db.set_value(
		"Communication", doc.name, "communication_date", now_datetime(), update_modified=False
	)


def get_scheduled_email(name: str):
	"""Return the Communication and its queued emails, if it's still waiting to be sent."""
	communication = frappe.get_doc("Communication", name)

	if communication.owner != frappe.session.user:
		frappe.throw(_("You can only change emails you scheduled"), frappe.PermissionError)

	if communication.delivery_status != "Scheduled":
		frappe.throw(_("This email is no longer scheduled"))

	# Lock the queue rows so the scheduler can't pick them up while we change them
	EmailQueue = frappe.qb.DocType("Email Queue")
	queues = (
		frappe.qb.from_(EmailQueue)
		.select(EmailQueue.name, EmailQueue.status)
		.where(EmailQueue.communication == name)
		.for_update()
		.run(as_dict=True)
	)
	if any(q.status != "Not Sent" for q in queues):
		frappe.throw(_("This email is already being sent"))

	return communication, [q.name for q in queues]
