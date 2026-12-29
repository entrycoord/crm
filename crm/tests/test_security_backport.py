"""Attacks as the attacking role. Every test performs one and expects it to fail; the `allowed`
tests keep the users who may do the same thing working."""

from unittest.mock import MagicMock, patch

import frappe
from frappe.client import get as client_get
from frappe.client import get_list as client_get_list
from frappe.client import insert as client_insert
from frappe.client import set_value as client_set_value
from frappe.handler import run_doc_method
from frappe.utils import add_days, now
from frappe.utils.nestedset import rebuild_tree

from crm.tests import CRMTestCase

SALES_USER = "sec-rep@example.com"
OTHER_REP = "sec-other-rep@example.com"
SALES_MANAGER = "sec-manager@example.com"
WEBSITE_USER = "sec-portal@example.com"
ADMIN_VICTIM = "sec-admin@example.com"

USERS = {
	SALES_USER: ["Sales User"],
	OTHER_REP: ["Sales User"],
	SALES_MANAGER: ["Sales Manager", "Sales User"],
	WEBSITE_USER: [],
	ADMIN_VICTIM: ["System Manager"],
}

ATTACK_REFUSED = (frappe.PermissionError, frappe.ValidationError)


class SecurityTestCase(CRMTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		# lead and deal hooks commit; without this the rollback below would not clean up
		for target, name in ((frappe.db, "commit"), (frappe, "sendmail")):
			patcher = patch.object(target, name)
			setattr(self, f"mock_{name}", patcher.start())
			self.addCleanup(patcher.stop)
		self.addCleanup(self.clean_up)
		for email, roles in USERS.items():
			make_user(email, roles)

	def clean_up(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		frappe.clear_cache()

	def act_as(self, user):
		frappe.set_user(user)

	def as_post_request(self):
		"""`run_doc_method` checks the HTTP method of the request."""
		return patch.object(frappe.local, "request", MagicMock(method="POST"), create=True)

	def make_deal(self, owner, **fields):
		return frappe.get_doc(
			{"doctype": "CRM Deal", "deal_owner": owner, "first_name": "Victim", **fields}
		).insert(ignore_permissions=True)


class InvitationTestCase(SecurityTestCase):
	def invite(self, email, role="Sales User", by="Administrator"):
		frappe.set_user(by)
		invitation = frappe.get_doc(doctype="CRM Invitation", email=email, role=role).insert(
			ignore_permissions=True
		)
		frappe.set_user("Administrator")
		return invitation

	def mailed_key(self):
		"""The key as the invitee gets it: it exists nowhere but in the mail."""
		return self.mock_sendmail.call_args.kwargs["args"]["invite_link"].split("key=")[1]

	def follow_link(self, key, user="Guest"):
		from crm.api import accept_invitation

		self.act_as(user)
		try:
			accept_invitation(key=key)
		finally:
			frappe.set_user("Administrator")

	def status(self, invitation):
		return frappe.db.get_value("CRM Invitation", invitation.name, "status")


class TestInvitationEscalation(InvitationTestCase):
	"""S1: what each role can do with an invitation"""

	def test_sales_manager_cannot_create_system_manager_invitation(self):
		self.act_as(SALES_MANAGER)
		with self.assertRaises(ATTACK_REFUSED):
			client_insert(
				{"doctype": "CRM Invitation", "email": "sec-evil@example.com", "role": "System Manager"}
			)

	def test_sales_manager_cannot_change_a_pending_invitation(self):
		invitation = self.invite("sec-new@example.com")
		self.act_as(SALES_MANAGER)
		for field, value in (
			("role", "System Manager"),
			("invited_by", "Administrator"),
			("status", "Expired"),
		):
			with self.assertRaises(ATTACK_REFUSED, msg=field):
				client_set_value("CRM Invitation", invitation.name, field, value)

	def test_sales_user_cannot_read_invitations(self):
		invitation = self.invite("sec-new@example.com", "System Manager")
		self.act_as(SALES_USER)
		with self.assertRaises(ATTACK_REFUSED):
			client_get_list("CRM Invitation", filters={"name": invitation.name})
		with self.assertRaises(ATTACK_REFUSED):
			client_get("CRM Invitation", invitation.name)

	def test_sales_manager_sees_only_what_the_invitation_page_needs(self):
		from crm.utils.settings_pages import collect_settings_access

		invitation = self.invite("sec-new@example.com")
		self.act_as(SALES_MANAGER)
		# the invitation page stays, with its query
		self.assertTrue(collect_settings_access()["Invite User"])
		rows = client_get_list(
			"CRM Invitation", filters={"status": "Pending"}, fields=["name", "email", "role"]
		)
		self.assertIn(invitation.name, [row["name"] for row in rows])
		doc = client_get("CRM Invitation", invitation.name)
		for field in ("key", "invited_by", "email_sent_at", "accepted_at"):
			self.assertFalse(doc.get(field), field)
		for ptype in ("share", "export", "report", "print", "email"):
			self.assertFalse(frappe.has_permission("CRM Invitation", ptype), ptype)
		frappe.delete_doc("CRM Invitation", invitation.name)

	def test_only_a_hash_of_the_key_is_stored(self):
		invitation = self.invite("sec-new@example.com")
		key = self.mailed_key()
		stored = frappe.db.get_value("CRM Invitation", invitation.name, "key")
		self.assertNotEqual(stored, key)
		self.assertEqual(stored, frappe.utils.sha256_hash(key))
		self.assertGreaterEqual(len(key), 32)
		# whoever reads the table gets nothing he can follow
		with self.assertRaises(ATTACK_REFUSED):
			self.follow_link(stored)

	def test_invitation_link_does_not_log_in_an_existing_user(self):
		from crm.api import accept_invitation

		invitation = self.invite(ADMIN_VICTIM)
		self.act_as("Guest")
		with patch.object(frappe.local, "login_manager", create=True) as login_manager:
			accept_invitation(key=self.mailed_key())
		login_manager.login_as.assert_not_called()
		frappe.set_user("Administrator")
		self.assertEqual(self.status(invitation), "Pending")

	def test_sales_manager_cannot_accept_the_invitation_of_an_existing_user(self):
		invitation = self.invite(ADMIN_VICTIM, "Sales User", by=SALES_MANAGER)
		self.act_as(SALES_MANAGER)
		with self.as_post_request(), self.assertRaises(ATTACK_REFUSED):
			run_doc_method("accept_invitation", dt="CRM Invitation", dn=invitation.name)

	def test_sales_manager_cannot_accept_a_system_manager_invitation(self):
		invitation = self.invite("sec-new@example.com", "System Manager")
		self.act_as(SALES_MANAGER)
		with self.as_post_request(), self.assertRaises(ATTACK_REFUSED):
			run_doc_method("accept_invitation", dt="CRM Invitation", dn=invitation.name)

	def test_forged_document_does_not_raise_the_role(self):
		invitation = self.invite("sec-new@example.com", "Sales User", by=SALES_MANAGER)
		forged = invitation.reload().as_dict()
		forged["role"] = "System Manager"
		forged["invited_by"] = "Administrator"
		self.act_as(SALES_MANAGER)
		with self.as_post_request():
			try:
				run_doc_method("accept_invitation", docs=frappe.as_json(forged))
			except ATTACK_REFUSED:
				return
		# a request that raises is rolled back, one that does not must not have raised the role
		frappe.set_user("Administrator")
		self.assertNotIn("System Manager", frappe.get_roles("sec-new@example.com"))


class TestInvitationAccept(InvitationTestCase):
	"""S1: what is checked again when an invitation is accepted"""

	def assert_refused(self, invitation, key):
		with self.assertRaises(ATTACK_REFUSED):
			self.follow_link(key)
		self.assertFalse(frappe.db.exists("User", invitation.email))

	def test_disabled_inviter(self):
		invitation = self.invite("sec-new@example.com", by=SALES_MANAGER)
		key = self.mailed_key()
		frappe.db.set_value("User", SALES_MANAGER, "enabled", 0)
		self.assert_refused(invitation, key)

	def test_inviter_who_lost_the_role(self):
		invitation = self.invite("sec-new@example.com", "System Manager", by=ADMIN_VICTIM)
		key = self.mailed_key()
		frappe.get_doc("User", ADMIN_VICTIM).remove_roles("System Manager")
		self.assert_refused(invitation, key)

	def test_old_invitation_still_marked_pending(self):
		invitation = self.invite("sec-new@example.com")
		key = self.mailed_key()
		frappe.db.set_value(
			"CRM Invitation",
			invitation.name,
			"creation",
			add_days(now(), -4),
			update_modified=False,
		)
		self.assert_refused(invitation, key)

	def test_expired_invitation(self):
		invitation = self.invite("sec-new@example.com")
		key = self.mailed_key()
		frappe.db.set_value("CRM Invitation", invitation.name, "status", "Expired")
		self.assert_refused(invitation, key)

	def test_existing_user_gets_no_higher_role_from_a_sales_manager(self):
		user = frappe.get_doc("User", WEBSITE_USER)
		invitation = self.invite(WEBSITE_USER, "Sales User", by=SALES_MANAGER)
		key = self.mailed_key()
		with self.assertRaises(ATTACK_REFUSED):
			self.follow_link(key, user=WEBSITE_USER)
		self.assertNotIn("Sales User", frappe.get_roles(WEBSITE_USER))
		self.assertEqual(len(user.reload().block_modules), 0)
		self.assertEqual(self.status(invitation), "Pending")

	def test_existing_user_who_has_the_role_is_not_touched_for_a_sales_manager(self):
		invitation = self.invite(ADMIN_VICTIM, "Sales User", by=SALES_MANAGER)
		frappe.get_doc("User", ADMIN_VICTIM).add_roles("Sales User")
		self.follow_link(self.mailed_key(), user=ADMIN_VICTIM)
		self.assertEqual(self.status(invitation), "Accepted")
		self.assertEqual(len(frappe.get_doc("User", ADMIN_VICTIM).block_modules), 0)

	def test_allowed_invitation_flow_still_works(self):
		from crm.api import invite_by_email

		self.act_as(SALES_MANAGER)
		result = invite_by_email("sec-hire@example.com", "Sales User")
		self.assertEqual(result["to_invite"], ["sec-hire@example.com"])
		self.follow_link(self.mailed_key())
		self.assertIn("/update-password?key=", frappe.local.response["location"])
		self.assertIn("Sales User", frappe.get_roles("sec-hire@example.com"))

		# an existing user logs in first, then the same link accepts a System Manager's invitation
		self.invite(OTHER_REP, "Sales Manager", by=ADMIN_VICTIM)
		key = self.mailed_key()
		self.follow_link(key)
		self.assertTrue(frappe.local.response["location"].startswith("/login?redirect-to="))
		self.follow_link(key, user=OTHER_REP)
		self.assertIn("Sales Manager", frappe.get_roles(OTHER_REP))

	def test_expired_invitation_can_be_sent_again(self):
		from crm.api import invite_by_email

		invitation = self.invite("sec-hire@example.com")
		frappe.db.set_value("CRM Invitation", invitation.name, "status", "Expired")
		self.act_as(SALES_MANAGER)
		self.assertEqual(
			invite_by_email("sec-hire@example.com", "Sales User")["to_invite"], ["sec-hire@example.com"]
		)
		self.assertEqual(invite_by_email("sec-hire@example.com", "Sales User")["to_invite"], [])


class TestPlainKeyPatch(InvitationTestCase):
	"""S1, data already there"""

	def test_patch_expires_open_invitations_with_a_readable_key(self):
		from crm.patches.v1_0.expire_plain_key_invitations import execute

		def stored(email, status, key):
			name = self.invite(email).name
			frappe.db.set_value("CRM Invitation", name, {"status": status, "key": key})
			return name

		open_one = stored("sec-a@example.com", "Pending", "0123456789ab")
		closed = stored("sec-b@example.com", "Expired", "ba9876543210")
		hashed = self.invite("sec-c@example.com")
		hashed_key = self.mailed_key()

		for _run in range(2):
			execute()
			self.assertEqual(
				frappe.db.get_value("CRM Invitation", open_one, ["status", "key"]), ("Expired", None)
			)
			self.assertEqual(
				frappe.db.get_value("CRM Invitation", closed, ["status", "key"]), ("Expired", None)
			)
			self.assertEqual(self.status(hashed), "Pending")
		self.follow_link(hashed_key)
		self.assertEqual(self.status(hashed), "Accepted")


class TestRecordingProxy(SecurityTestCase):
	"""S2"""

	def make_call(self, url, medium="Manual"):
		return frappe.get_doc(
			{
				"doctype": "CRM Call Log",
				"id": frappe.generate_hash(length=10),
				"type": "Outgoing",
				"from": "1",
				"to": "2",
				"status": "Completed",
				"telephony_medium": medium,
				"recording_url": url,
			}
		).insert()

	def proxy(self, call, content_type):
		from crm.integrations.api import get_recording_url

		upstream = MagicMock(status_code=200, headers={"Content-Type": content_type})
		upstream.iter_content.return_value = iter([b"<script>alert(1)</script>"])
		with (
			patch("crm.integrations.api._get_recording_credentials", return_value=("key", "secret")),
			patch("crm.integrations.api._fetch_recording", return_value=upstream) as fetch,
			patch("crm.integrations.api.frappe.get_request_header", return_value=None),
		):
			response = get_recording_url(call.name)
		return response, fetch.call_args.args[1]

	def test_sales_user_cannot_serve_a_page_from_the_crm_origin(self):
		self.act_as(SALES_USER)
		call = self.make_call("https://attacker.example/x.html")
		for content_type in ("text/html", "image/svg+xml", "audio/mpeg, text/html"):
			response, _auth = self.proxy(call, content_type)
			self.assertEqual(response.mimetype, "application/octet-stream", content_type)
			self.assertEqual(response.headers.get("Content-Disposition"), "attachment")
			self.assertEqual(response.headers.get("X-Content-Type-Options"), "nosniff")
			self.assertEqual(response.headers.get("Content-Security-Policy"), "sandbox")

	def test_sales_user_cannot_send_provider_credentials_to_his_host(self):
		self.act_as(SALES_USER)
		for medium in ("Twilio", "Exotel"):
			call = self.make_call("https://attacker.example/a.mp3", medium)
			_response, auth = self.proxy(call, "audio/mpeg")
			self.assertIsNone(auth, medium)

	def test_allowed_recording_still_plays_with_credentials(self):
		self.act_as(SALES_USER)
		call = self.make_call("https://api.twilio.com/2010-04-01/Accounts/AC1/Recordings/RE1", "Twilio")
		response, auth = self.proxy(call, "audio/mpeg")
		self.assertEqual(response.mimetype, "audio/mpeg")
		self.assertIsNone(response.headers.get("Content-Disposition"))
		self.assertEqual(auth, ("key", "secret"))


class TestMailBody(SecurityTestCase):
	"""S3, the server side"""

	PAYLOADS = (
		'"<img src=x onerror=alert(1)>"',
		'["<img src=x onerror=alert(1)>"]',
	)

	def receive(self, body):
		from frappe.email.receive import InboundMail

		account = frappe.get_doc({"doctype": "Email Account", "email_id": "inbox@example.com"})
		raw = (
			"From: stranger@evil.example\r\nTo: inbox@example.com\r\nSubject: hello\r\n"
			f"Message-ID: <{frappe.generate_hash(length=10)}@evil.example>\r\n"
			"Content-Type: text/html; charset=utf-8\r\n\r\n" + body
		)
		return InboundMail(raw.encode(), account).process()

	def test_mail_body_that_is_a_json_string_is_sanitized(self):
		for body in self.PAYLOADS:
			communication = self.receive(body)
			stored = frappe.db.get_value("Communication", communication.name, "content")
			self.assertNotIn("onerror", stored, body)

	def test_ordinary_mail_keeps_its_markup(self):
		communication = self.receive('<p style="color: red">Hello <b>there</b></p>')
		stored = frappe.db.get_value("Communication", communication.name, "content")
		self.assertIn("<b>there</b>", stored)


class TestToDoAssignment(SecurityTestCase):
	"""S4"""

	def test_sales_user_cannot_point_an_own_todo_at_a_foreign_deal(self):
		deal = self.make_deal(OTHER_REP)
		for hierarchy in (0, 1):
			frappe.set_user("Administrator")
			set_hierarchy(hierarchy)
			self.act_as(SALES_USER)
			self.assertFalse(frappe.has_permission("CRM Deal", "read", deal.name))
			todo = client_insert({"doctype": "ToDo", "description": "mine", "allocated_to": SALES_USER})
			with self.assertRaises(ATTACK_REFUSED):
				client_set_value(
					"ToDo", todo.name, {"reference_type": "CRM Deal", "reference_name": deal.name}
				)

	def test_former_assignee_cannot_reopen_the_todo(self):
		deal = self.make_deal(OTHER_REP)
		todo = frappe.get_doc(
			{
				"doctype": "ToDo",
				"description": "old",
				"allocated_to": SALES_USER,
				"reference_type": "CRM Deal",
				"reference_name": deal.name,
				"status": "Cancelled",
			}
		).insert(ignore_permissions=True)
		frappe.db.set_value("CRM Deal", deal.name, "deal_owner", OTHER_REP)
		frappe.db.delete("DocShare", {"share_name": deal.name, "user": SALES_USER})
		self.act_as(SALES_USER)
		with self.assertRaises(ATTACK_REFUSED):
			client_set_value("ToDo", todo.name, "status", "Open")

	def test_assignee_still_closes_his_todo(self):
		deal = self.make_deal(SALES_USER)
		self.act_as(SALES_USER)
		todo = client_insert(
			{
				"doctype": "ToDo",
				"description": "mine",
				"allocated_to": SALES_USER,
				"reference_type": "CRM Deal",
				"reference_name": deal.name,
			}
		)
		client_set_value("ToDo", todo.name, "status", "Closed")


class TestNoteAndTaskScope(SecurityTestCase):
	"""S5"""

	def setUp(self):
		super().setUp()
		set_hierarchy(1)
		self.deal = self.make_deal(OTHER_REP)
		reference = {"reference_doctype": "CRM Deal", "reference_docname": self.deal.name}
		self.note = frappe.get_doc(
			{"doctype": "FCRM Note", "title": "secret", "content": "price is 1", **reference}
		).insert(ignore_permissions=True)
		self.task = frappe.get_doc({"doctype": "CRM Task", "title": "secret", **reference}).insert(
			ignore_permissions=True
		)

	def test_sales_user_cannot_list_foreign_notes_and_tasks(self):
		self.act_as(SALES_USER)
		for doctype, doc in (("FCRM Note", self.note), ("CRM Task", self.task)):
			self.assertFalse(client_get_list(doctype, filters={"name": doc.name}), doctype)

	def test_sales_user_cannot_read_or_edit_a_foreign_note_and_task(self):
		self.act_as(SALES_USER)
		for doctype, doc in (("FCRM Note", self.note), ("CRM Task", self.task)):
			with self.assertRaises(ATTACK_REFUSED, msg=doctype):
				client_get(doctype, doc.name)
			with self.assertRaises(ATTACK_REFUSED, msg=doctype):
				client_set_value(doctype, doc.name, "title", "changed")

	def test_sales_user_cannot_file_a_note_under_a_foreign_deal(self):
		self.act_as(SALES_USER)
		with self.assertRaises(ATTACK_REFUSED):
			client_insert(
				{
					"doctype": "FCRM Note",
					"title": "planted",
					"reference_doctype": "CRM Deal",
					"reference_docname": self.deal.name,
				}
			)

	def test_sales_user_cannot_edit_a_foreign_task_through_his_call_log(self):
		from crm.integrations.api import add_task_to_call_log

		self.act_as(SALES_USER)
		call = make_call_log()
		with self.assertRaises(ATTACK_REFUSED):
			add_task_to_call_log(call.name, {"name": self.task.name, "title": "changed"})

	def test_sales_user_cannot_read_a_foreign_note_by_linking_it_to_his_call_log(self):
		unfiled = frappe.get_doc({"doctype": "FCRM Note", "title": "private"}).insert(ignore_permissions=True)
		frappe.db.set_value("FCRM Note", unfiled.name, "owner", OTHER_REP, update_modified=False)
		self.act_as(SALES_USER)
		try:
			make_call_log(note=unfiled.name)
		except ATTACK_REFUSED:
			pass
		self.assertFalse(frappe.has_permission("FCRM Note", "read", unfiled.name))

	def test_owner_still_works_with_his_note_and_task(self):
		self.act_as(OTHER_REP)
		for doctype, doc in (("FCRM Note", self.note), ("CRM Task", self.task)):
			self.assertTrue(client_get_list(doctype, filters={"name": doc.name}), doctype)
			client_set_value(doctype, doc.name, "title", "mine")

		from crm.api.activities import get_activities

		notes, tasks = get_activities(self.deal.name)[2:4]
		self.assertIn(self.note.name, [note["name"] for note in notes])
		self.assertIn(self.task.name, [task["name"] for task in tasks])


class TestHierarchyLeaks(SecurityTestCase):
	"""S6"""

	def setUp(self):
		super().setUp()
		manager = make_hierarchy_node(SALES_MANAGER, is_group=1)
		make_hierarchy_node(SALES_USER, reports_to=manager)
		rebuild_tree("CRM Sales Hierarchy")
		set_hierarchy(1)

	def total_deals(self, **kwargs):
		from crm.api.dashboard import get_chart

		rows = get_chart("deals_by_salesperson", "axis_chart", "2000-01-01", "2100-01-01", **kwargs)["data"]
		return {row["salesperson"]: row["deals"] for row in rows}

	def test_manager_in_the_tree_does_not_get_outsiders_figures(self):
		self.make_deal(OTHER_REP)
		self.make_deal(SALES_USER)
		outsider = frappe.get_cached_value("User", OTHER_REP, "full_name")
		member = frappe.get_cached_value("User", SALES_USER, "full_name")
		self.act_as(SALES_MANAGER)
		figures = self.total_deals()
		self.assertNotIn(outsider, figures)
		self.assertIn(member, figures)

	def test_manager_in_the_tree_cannot_ask_for_an_outsider(self):
		self.make_deal(OTHER_REP)
		self.act_as(SALES_MANAGER)
		try:
			figures = self.total_deals(user=OTHER_REP)
		except ATTACK_REFUSED:
			return
		self.assertFalse(figures)

	def test_dashboard_of_the_manager_still_builds(self):
		from crm.api.dashboard import get_dashboard

		self.make_deal(SALES_USER)
		for user in (SALES_MANAGER, SALES_USER, "Administrator"):
			self.act_as(user)
			self.assertTrue(get_dashboard("2000-01-01", "2100-01-01"))

	def test_contact_does_not_reveal_foreign_deals(self):
		from crm.api.contact import get_linked_deals

		contact = make_contact("+36201110001")
		foreign = self.make_deal(OTHER_REP, contacts=[{"contact": contact.name, "is_primary": 1}])
		own = self.make_deal(SALES_USER, contacts=[{"contact": contact.name, "is_primary": 1}])
		self.act_as(SALES_USER)
		names = [deal["name"] for deal in get_linked_deals(contact.name)]
		self.assertNotIn(foreign.name, names)
		self.assertIn(own.name, names)


class TestPrices(SecurityTestCase):
	"""S7"""

	def setUp(self):
		super().setUp()
		# with the ERP integration on, products come from ERP Items only
		frappe.db.set_single_value("ERPNext CRM Settings", "enabled", 0)
		self.product = frappe.get_doc(
			{
				"doctype": "CRM Product",
				"product_code": "SEC-1",
				"product_name": "Secret",
				"standard_rate": 42,
			}
		).insert(ignore_permissions=True)

	def rate(self, **kwargs):
		from crm.fcrm.doctype.crm_products.crm_products import get_product_rate_details

		return get_product_rate_details(self.product.name, **kwargs)

	def test_portal_user_cannot_read_a_price(self):
		self.act_as(WEBSITE_USER)
		with self.assertRaises(ATTACK_REFUSED):
			self.rate()

	def test_sales_user_cannot_price_in_a_foreign_deal(self):
		deal = self.make_deal(OTHER_REP)
		self.act_as(SALES_USER)
		with self.assertRaises(ATTACK_REFUSED):
			self.rate(deal=deal.name)

	def test_sales_user_still_gets_the_rate(self):
		deal = self.make_deal(SALES_USER)
		self.act_as(SALES_USER)
		self.assertEqual(self.rate(deal=deal.name)["rate"], 42)
		self.assertEqual(self.rate(deal="CRM-LEAD-not-a-deal")["rate"], 42)


class TestERPLinks(SecurityTestCase):
	"""S8"""

	def setUp(self):
		super().setUp()
		if "erpnext" not in frappe.get_installed_apps():
			self.skipTest("needs ERPNext")
		frappe.db.set_single_value(
			"ERPNext CRM Settings", {"enabled": 1, "is_erpnext_in_different_site": 0}
		)
		self.organization = frappe.get_doc(
			{"doctype": "CRM Organization", "organization_name": "Sec Victim Ltd"}
		).insert(ignore_permissions=True)
		self.deal = self.make_deal(OTHER_REP, organization=self.organization.name)

	def erp(self):
		from crm.fcrm.doctype.erpnext_crm_settings import erpnext_crm_settings

		return erpnext_crm_settings

	def test_outsiders_cannot_read_customer_or_quotation_links(self):
		for user in (WEBSITE_USER, SALES_USER):
			self.act_as(user)
			with self.assertRaises(ATTACK_REFUSED, msg=user):
				self.erp().get_customer_link(self.deal.name)
			with self.assertRaises(ATTACK_REFUSED, msg=user):
				self.erp().get_quotation_url(self.deal.name, self.organization.name)

	def test_sales_user_cannot_ask_for_the_address_of_another_organization(self):
		own = self.make_deal(SALES_USER)
		self.act_as(SALES_USER)
		with self.assertRaises(ATTACK_REFUSED):
			self.erp().get_quotation_url(own.name, self.organization.name)

	def check_customer(self, user):
		"""`check_customer_for_quotation` on a quotation of the victim deal, without creating anything."""
		quotation = frappe.new_doc("Quotation")
		quotation.name = "SEC-QTN-1"
		quotation.db_insert()
		real_get_value = frappe.db.get_value

		def get_value(doctype, *args, **kwargs):
			# the `crm_deal` link is a custom field, not there on every test site
			if doctype == "Quotation" and args[:2] == ("SEC-QTN-1", "crm_deal"):
				return self.deal.name
			return real_get_value(doctype, *args, **kwargs)

		self.act_as(user)
		with (
			patch.object(frappe.db, "get_value", side_effect=get_value),
			patch.object(self.erp(), "check_customer_for_deal") as create,
		):
			try:
				self.erp().check_customer_for_quotation("SEC-QTN-1")
			except ATTACK_REFUSED:
				pass
		return create.called

	def test_portal_user_cannot_create_a_customer_through_a_quotation(self):
		self.assertFalse(self.check_customer(WEBSITE_USER))

	def test_owner_still_creates_a_customer_through_a_quotation(self):
		self.assertTrue(self.check_customer(OTHER_REP))

	def test_owner_still_gets_the_links(self):
		self.act_as(OTHER_REP)
		self.erp().get_customer_link(self.deal.name)
		url = self.erp().get_quotation_url(self.deal.name, self.organization.name)
		self.assertIn("crm_deal=", url)


class TestQuickFilters(SecurityTestCase):
	"""S9"""

	def update(self, doctype):
		from crm.api.doc import update_quick_filters

		update_quick_filters('["email"]', "[]", doctype)

	def test_outsiders_cannot_change_quick_filters_of_any_doctype(self):
		for user in (WEBSITE_USER, SALES_USER):
			self.act_as(user)
			with self.assertRaises(ATTACK_REFUSED, msg=user):
				self.update("User")
		frappe.set_user("Administrator")
		self.assertFalse(
			frappe.db.exists(
				"Property Setter",
				{"doc_type": "User", "field_name": "email", "property": "in_standard_filter"},
			)
		)

	def test_manager_still_changes_quick_filters(self):
		self.act_as(SALES_MANAGER)
		self.update("CRM Lead")


class TestPhoneLookup(SecurityTestCase):
	"""S10"""

	NUMBER = "+36201110002"

	def setUp(self):
		super().setUp()
		self.contact = make_contact(self.NUMBER)
		self.lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Hidden", "lead_owner": OTHER_REP, "mobile_no": "+36201110003"}
		).insert(ignore_permissions=True)

	def lookup(self, number):
		from crm.integrations.api import get_contact_by_phone_number, get_contact_lead_or_deal_from_number

		return get_contact_by_phone_number(number), get_contact_lead_or_deal_from_number(number)

	def test_portal_user_learns_nothing_from_a_number(self):
		self.act_as(WEBSITE_USER)
		for number in (self.NUMBER, self.lead.mobile_no):
			contact, record = self.lookup(number)
			self.assertFalse(contact.get("name"), number)
			self.assertEqual(tuple(record), (None, None))

	def test_sales_user_learns_nothing_about_a_foreign_lead(self):
		self.act_as(SALES_USER)
		contact, record = self.lookup(self.lead.mobile_no)
		self.assertFalse(contact.get("name"))
		self.assertEqual(tuple(record), (None, None))

	def test_owner_still_finds_his_lead(self):
		self.act_as(OTHER_REP)
		self.assertEqual(self.lookup(self.lead.mobile_no)[1], (self.lead.name, "CRM Lead"))


class TestRestoreDefaults(SecurityTestCase):
	"""S11"""

	def run_on_settings(self, method):
		run_doc_method(method, dt="FCRM Settings", dn="FCRM Settings", args='{"force": 1}')

	def test_sales_roles_cannot_restore_defaults_or_demo_data(self):
		for user in (SALES_USER, SALES_MANAGER):
			for method, target in (
				("restore_defaults", "after_install"),
				("restore_demo_data", "create_demo_data"),
			):
				self.act_as(user)
				with (
					patch(f"crm.fcrm.doctype.fcrm_settings.fcrm_settings.{target}") as called,
					self.as_post_request(),
				):
					with self.assertRaises(ATTACK_REFUSED, msg=f"{user} {method}"):
						self.run_on_settings(method)
				called.assert_not_called()


class TestSmallHoles(SecurityTestCase):
	"""S12"""

	def test_portal_user_cannot_probe_unsubscribed_emails(self):
		from crm.api import get_unsubscribed_emails

		self.act_as(WEBSITE_USER)
		with self.assertRaises(ATTACK_REFUSED):
			get_unsubscribed_emails(["a@example.com"], "User", WEBSITE_USER)

	def make_view(self, user, **fields):
		return frappe.get_doc(
			{
				"doctype": "CRM View Settings",
				"label": "sec view",
				"dt": "CRM Lead",
				"type": "list",
				"user": user,
				**fields,
			}
		).insert(ignore_permissions=True)

	def test_sales_user_cannot_change_another_users_view(self):
		private = self.make_view(OTHER_REP)
		shared = self.make_view("", public=1)
		self.act_as(SALES_USER)
		for view in (private, shared):
			with self.assertRaises(ATTACK_REFUSED):
				client_set_value("CRM View Settings", view.name, "filters", "{}")

	def test_sales_user_cannot_flag_or_rewrite_another_users_view(self):
		from crm.fcrm.doctype.crm_view_settings.crm_view_settings import (
			fetch_and_update_kanban_columns,
			set_as_default,
		)

		private = self.make_view(OTHER_REP)
		kanban = self.make_view(OTHER_REP, type="kanban", column_field="status", kanban_columns="[]")
		self.act_as(SALES_USER)
		with self.assertRaises(ATTACK_REFUSED):
			set_as_default(private.name)
		with self.assertRaises(ATTACK_REFUSED):
			fetch_and_update_kanban_columns(kanban.name)
		frappe.set_user("Administrator")
		self.assertFalse(frappe.db.get_value("CRM View Settings", private.name, "is_default"))

	def test_sales_user_still_uses_his_own_view(self):
		from crm.fcrm.doctype.crm_view_settings.crm_view_settings import set_as_default

		own = self.make_view(SALES_USER)
		shared = self.make_view("", public=1)
		self.act_as(SALES_USER)
		client_set_value("CRM View Settings", own.name, "filters", "{}")
		set_as_default(own.name)
		set_as_default(shared.name)

	def test_portal_user_cannot_list_assignment_rules(self):
		from crm.api.assignment_rule import get_assignment_rules_list

		self.act_as(WEBSITE_USER)
		with self.assertRaises(ATTACK_REFUSED):
			get_assignment_rules_list()

	def test_manager_still_lists_assignment_rules(self):
		from crm.api.assignment_rule import get_assignment_rules_list

		self.act_as(SALES_MANAGER)
		get_assignment_rules_list()

	def test_bulk_delete_does_not_unlink_what_the_user_cannot_delete(self):
		from crm.api.doc import delete_bulk_docs

		deal = self.make_deal(OTHER_REP)
		task = frappe.get_doc(
			{
				"doctype": "CRM Task",
				"title": "linked",
				"reference_doctype": "CRM Deal",
				"reference_docname": deal.name,
			}
		).insert(ignore_permissions=True)
		self.act_as(SALES_USER)
		try:
			delete_bulk_docs("CRM Deal", [deal.name], delete_linked=True)
		except ATTACK_REFUSED:
			pass
		frappe.set_user("Administrator")
		self.assertEqual(frappe.db.get_value("CRM Task", task.name, "reference_docname"), deal.name)

	def test_sales_manager_cannot_reset_the_erp_form_script(self):
		for user in (SALES_USER, SALES_MANAGER):
			self.act_as(user)
			with self.as_post_request():
				with self.assertRaises(ATTACK_REFUSED, msg=user):
					run_doc_method(
						"reset_erpnext_form_script", dt="ERPNext CRM Settings", dn="ERPNext CRM Settings"
					)

	def test_exchange_rate_arguments_do_not_reach_the_url_unchecked(self):
		from crm.api.exchange_rate import get_exchange_rate

		self.act_as(WEBSITE_USER)
		with patch("crm.api.exchange_rate.requests.get") as http_get:
			for args in (("EUR", "HUF", "../../x?"), ("EUR&x=1", "HUF", None)):
				with self.assertRaises(Exception):
					get_exchange_rate(*args)
		http_get.assert_not_called()

	def test_changing_methods_are_post_only(self):
		from crm.api.email import send_scheduled_email_now
		from crm.fcrm.doctype.crm_view_settings.crm_view_settings import (
			fetch_and_update_kanban_columns,
			set_as_default,
		)

		for method in (send_scheduled_email_now, set_as_default, fetch_and_update_kanban_columns):
			# a list on Frappe 16.54, a tuple on 16.68
			self.assertEqual(
				list(frappe.allowed_http_methods_for_whitelisted_func[method]), ["POST"], method.__name__
			)

	def test_facebook_page_helpers_are_not_reachable_over_http(self):
		from crm.lead_syncing.doctype.lead_sync_source import facebook

		for method in (facebook.fetch_and_store_pages_from_facebook, facebook.get_pages_with_forms):
			self.assertNotIn(method, frappe.whitelisted, method.__name__)


class TestDormantTelephony(SecurityTestCase):
	"""S13"""

	def test_portal_user_cannot_start_an_exotel_call(self):
		from crm.integrations.exotel.handler import make_a_call

		self.act_as(WEBSITE_USER)
		with patch("crm.integrations.exotel.handler.is_integration_enabled", return_value=False):
			with self.assertRaises(frappe.PermissionError):
				make_a_call("+36201110004")

	def test_caller_numbers_cannot_be_chosen_by_the_client(self):
		from inspect import signature

		from crm.integrations.exotel.handler import make_a_call

		self.assertNotIn("from_number", signature(make_a_call).parameters)
		self.assertNotIn("caller_id", signature(make_a_call).parameters)

	def test_unsigned_twilio_webhook_is_refused(self):
		from crm.integrations.twilio.api import validate_twilio_request

		twilio = MagicMock(account_sid="AC1")
		twilio.settings.get_password.return_value = "token"
		request = MagicMock(
			host="crm.example.com", path="/api/method/x", query_string=b"", form={"AccountSid": "AC1"}
		)
		with (
			patch("crm.integrations.twilio.api.Twilio.connect", return_value=twilio),
			patch.object(frappe.local, "request", request, create=True),
			patch("frappe.get_request_header", return_value="forged"),
		):
			with self.assertRaises(frappe.PermissionError):
				validate_twilio_request(frappe._dict(AccountSid="AC1"))


def make_user(email, roles):
	if frappe.db.exists("User", email):
		return
	user = frappe.get_doc(
		{
			"doctype": "User",
			"email": email,
			"first_name": email.split("@")[0],
			"send_welcome_email": 0,
			"user_type": "System User" if roles else "Website User",
			"roles": [{"role": role} for role in roles],
		}
	)
	user.insert(ignore_permissions=True)


def make_contact(number):
	return frappe.get_doc(
		{
			"doctype": "Contact",
			"first_name": "Phone",
			"phone_nos": [{"phone": number, "is_primary_mobile_no": 1}],
		}
	).insert(ignore_permissions=True)


def make_call_log(**fields):
	return frappe.get_doc(
		{
			"doctype": "CRM Call Log",
			"id": frappe.generate_hash(length=10),
			"type": "Outgoing",
			"from": "1",
			"to": "2",
			"status": "Completed",
			**fields,
		}
	).insert()


def make_hierarchy_node(user, is_group=0, reports_to=None):
	frappe.db.delete("CRM Sales Hierarchy", {"user": user})
	return (
		frappe.get_doc(
			{"doctype": "CRM Sales Hierarchy", "user": user, "is_group": is_group, "reports_to": reports_to}
		)
		.insert(ignore_permissions=True)
		.name
	)


def set_hierarchy(enabled):
	frappe.db.set_single_value("FCRM Settings", "enable_sales_hierarchy", enabled)
