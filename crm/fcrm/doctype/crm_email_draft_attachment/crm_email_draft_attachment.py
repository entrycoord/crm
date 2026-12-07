# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class CRMEmailDraftAttachment(Document):
	"""A file reference of a draft: data, not a Link, so a draft never blocks deleting the file."""
