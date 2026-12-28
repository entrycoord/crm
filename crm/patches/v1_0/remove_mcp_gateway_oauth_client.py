import frappe

# the OAuth client upstream registers on every migrate for an outside AI gateway
CLIENT_ID = "mcp-gateway"


def execute():
	"""Remove the outside gateway's OAuth client with everything it issued, so that no token of it keeps
	working. This build does not ship the gateway sign-in (`crm.api.connector` upstream)."""
	frappe.db.delete("OAuth Bearer Token", {"client": CLIENT_ID})
	frappe.db.delete("OAuth Authorization Code", {"client": CLIENT_ID})
	if frappe.db.exists("OAuth Client", CLIENT_ID):
		frappe.delete_doc("OAuth Client", CLIENT_ID, ignore_permissions=True, force=True)
