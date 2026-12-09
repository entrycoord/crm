import frappe

# What a Lead or Deal is called when its title field is empty (a Deal without an Organization,
# a Lead without a name). The chain is: the doctype's `title_field`, then its `search_fields`
# (both set in Customize Form), then these generic defaults; the record id is the last resort.
# Each entry is one field, or several joined by a space. The frontend applies the chain
# (`utils/recordTitle.js`) to the `record_title_fields` boot key.
DEFAULT_FALLBACK_FIELDS = {
	"CRM Lead": [["lead_name"], ["first_name", "last_name"], ["organization"], ["email"]],
	"CRM Deal": [["organization"], ["organization_name"], ["lead_name"], ["first_name", "last_name"], ["email"]],
}

TITLE_DOCTYPES = tuple(DEFAULT_FALLBACK_FIELDS)


def get_title_fields(doctype: str) -> list[list[str]]:
	"""The chain of field groups that name a `doctype` record, without duplicates and only
	fields the DocType still has (a removed field drops out instead of breaking the title)."""
	meta = frappe.get_meta(doctype)
	configured = [meta.title_field, *(meta.search_fields or "").split(",")]
	chain = [[field.strip()] for field in configured if field and field.strip()]
	chain += DEFAULT_FALLBACK_FIELDS.get(doctype, [])

	result = []
	for group in chain:
		if group not in result and all(meta.has_field(field) for field in group):
			result.append(group)
	return result


def get_title_field_chains() -> dict[str, list[list[str]]]:
	return {doctype: get_title_fields(doctype) for doctype in TITLE_DOCTYPES}


def with_title_fields(doctype: str, fields: list[str]) -> list[str]:
	"""`fields` plus the fields the title chain of `doctype` reads, so list rows and kanban cards
	can name a record whose title field is empty. A copy: the caller's view `rows` stay as saved."""
	if doctype not in TITLE_DOCTYPES:
		return fields
	extra = [field for group in get_title_fields(doctype) for field in group]
	return [*fields, *[field for field in dict.fromkeys(extra) if field not in fields]]
