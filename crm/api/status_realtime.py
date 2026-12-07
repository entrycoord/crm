import frappe
from frappe.realtime import get_site_room

STATUSES_UPDATED_EVENT = "crm_statuses_updated"


def publish_statuses_updated(doc, method=None, *args, **kwargs):
	"""Tell every open CRM tab that a status list changed (insert, edit, rename, delete).

	Registered for the status doctypes in hooks.py. The status lists are cached in the
	browser, so without this a tab shows the old list until it is reloaded. A realtime
	failure must never block saving or deleting a status.
	"""
	try:
		frappe.publish_realtime(
			STATUSES_UPDATED_EVENT,
			{"doctype": doc.doctype},
			room=get_site_room(),
			after_commit=True,
		)
	except Exception:
		frappe.log_error(title="CRM status realtime update failed")
