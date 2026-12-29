"""Server-side email drafts: the API of the CRM email box (contract: docs/piszkozatok/email-draft-contract.md).

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_email_draft`). Every test rolls back.
Personas: a sales user who owns a lead and its drafts, another sales user without access to the lead, a sales manager,
a System Manager and a portal user.
"""

from unittest.mock import patch

import frappe
from frappe.utils import add_days, now_datetime, today

from crm.api.email_draft import (
	delete_draft,
	delete_drafts,
	get_config,
	get_draft,
	get_notify_choices,
	keep_draft,
	list_drafts,
	my_drafts,
	preview_cleanup,
	save_draft,
)
from crm.extends.email_draft import on_record_rename
from crm.fcrm.doctype.crm_email_draft.crm_email_draft import (
	MAX_ATTACHMENTS,
	MAX_DRAFTS_PER_RECORD,
	draft_settings,
)
from crm.tests.email_draft_helpers import (
	DRAFT,
	MANAGER,
	OTHER,
	OWNER,
	PORTAL,
	SETTINGS,
	SYSTEM_MANAGER,
	EmailDraftCase,
	backdate_draft,
	make_deal,
	make_draft_values,
	make_lead,
	make_private_file,
)


class TestEmailDraftApi(EmailDraftCase):
	def test_save_list_get_roundtrip(self):
		self.settings()
		name = self.draft(
			subject="Re: Your offer",
			subject_mode="custom",
			in_reply_to="",
			recipients="a@example.com, b@example.com",
			cc="c@example.com",
			signature_mode="user",
			sender="support@example.com",
			content="<p>Hello <b>there</b></p>",
		)
		with self.set_user(OWNER):
			items = list_drafts("CRM Lead", self.lead)
			draft = get_draft(name)
		self.assertEqual([i["name"] for i in items], [name])
		item = items[0]
		self.assertEqual(item["snippet"], "Hello there")
		self.assertEqual((item["to_first"], item["to_count"], item["cc_count"]), ("a@example.com", 2, 1))
		self.assertFalse(item["related"])
		self.assertEqual(item["expires_on"], str(add_days(today(), 90)))
		self.assertFalse(item["expiring_soon"])
		self.assertEqual(draft["subject"], "Re: Your offer")
		self.assertEqual(draft["subject_mode"], "custom")
		self.assertEqual(draft["signature_mode"], "user")
		self.assertEqual(draft["sender"], "support@example.com")
		self.assertEqual(draft["owner"], OWNER)
		self.assertEqual(draft["warnings"], [])
		self.assertNotIn("quoted_content", draft)
		self.assertEqual(frappe.db.get_value(DRAFT, name, "owner"), OWNER)

	def test_update_returns_new_version_and_keeps_one_draft(self):
		self.settings()
		first = self.save()
		with self.set_user(OWNER):
			second = save_draft(
				make_draft_values(self.reference, content="<p>Second text</p>"),
				name=first["name"],
				expected_modified=first["modified"],
				saved_by="Auto",
			)
			items = list_drafts("CRM Lead", self.lead)
		self.assertEqual(second["status"], "saved")
		self.assertEqual(second["name"], first["name"])
		self.assertEqual(len(items), 1)
		self.assertEqual((items[0]["saved_by"], items[0]["snippet"]), ("Auto", "Second text"))

	def test_conflict_keeps_the_server_copy(self):
		self.settings()
		first = self.save(last_edit_source="tab-1")
		with self.set_user(OWNER):
			save_draft(
				make_draft_values(self.reference, content="<p>Tab one wins</p>", last_edit_source="tab-1"),
				name=first["name"],
				expected_modified=first["modified"],
			)
			stale = save_draft(
				make_draft_values(self.reference, content="<p>Tab two is late</p>"),
				name=first["name"],
				expected_modified=first["modified"],
			)
			kept = get_draft(first["name"])
		self.assertEqual(stale["status"], "conflict")
		self.assertEqual(stale["server_edit_source"], "tab-1")
		self.assertEqual(stale["server_modified"], kept["modified"])
		self.assertIn("Tab one wins", kept["content"])

	def test_update_without_expected_version_is_refused(self):
		self.settings()
		first = self.save()
		with self.set_user(OWNER), self.assertRaises(frappe.ValidationError):
			save_draft(make_draft_values(self.reference), name=first["name"])

	def test_empty_new_draft_is_not_stored_and_an_emptied_draft_is_hidden(self):
		self.settings()
		with self.set_user(OWNER):
			result = save_draft(make_draft_values(self.reference, content="<p><br></p>"))
		self.assertEqual(result, {"status": "empty"})
		self.assertEqual(frappe.db.count(DRAFT), 0)

		first = self.save()
		with self.set_user(OWNER):
			save_draft(
				make_draft_values(self.reference, content="<p></p>"),
				name=first["name"],
				expected_modified=first["modified"],
			)
			self.assertEqual(list_drafts("CRM Lead", self.lead), [])
		self.assertTrue(frappe.db.exists(DRAFT, first["name"]))

	def test_content_is_sanitized_on_the_server(self):
		self.settings()
		name = self.draft(
			content='<p onclick="x()">Hi</p><script>alert(1)</script><img src=x onerror=alert(1)>'
		)
		content = frappe.db.get_value(DRAFT, name, "content")
		self.assertNotIn("script", content)
		self.assertNotIn("onclick", content)
		self.assertNotIn("onerror", content)
		self.assertIn("Hi", content)

	def test_the_signature_is_never_part_of_the_payload(self):
		self.settings()
		with self.assertRaisesRegex(frappe.ValidationError, "Unknown draft fields: quoted_content"):
			self.save(quoted_content="<p>CRM does not store a quote block</p>")

	def test_limits_name_the_cause(self):
		self.settings()
		with self.assertRaisesRegex(frappe.ValidationError, "too large"):
			self.save(content="<p>" + "x" * 2_100_000 + "</p>")
		with self.assertRaisesRegex(frappe.ValidationError, "To is longer"):
			self.save(recipients="a@example.com," * 1000)
		with self.assertRaisesRegex(frappe.ValidationError, "subject"):
			self.save(subject="s" * 300)
		with self.assertRaisesRegex(frappe.ValidationError, "Unknown draft fields"):
			self.save(contnet="<p>typo</p>")
		with self.assertRaisesRegex(frappe.ValidationError, "must be text"):
			self.save(content=["<p>x</p>"])
		files = [make_private_file(OWNER, self.reference) for _ in range(MAX_ATTACHMENTS + 1)]
		with self.assertRaisesRegex(frappe.ValidationError, "attachments at most"):
			self.save(attachments=[{"file": f} for f in files])
		self.assertEqual(frappe.db.count(DRAFT), 0)

	def test_the_twenty_first_draft_on_a_record_is_refused_not_dropped(self):
		self.settings()
		for _ in range(MAX_DRAFTS_PER_RECORD):
			self.draft()
		with self.assertRaisesRegex(frappe.ValidationError, "Delete one before saving another"):
			self.save()
		# the limit is per user and per record
		other_lead = make_lead(owner=OTHER)
		self.draft(user=OTHER, reference=("CRM Lead", other_lead))
		self.draft(reference=("CRM Lead", make_lead()))
		self.assertEqual(
			frappe.db.count(DRAFT, {"owner": OWNER, "reference_name": self.lead}), MAX_DRAFTS_PER_RECORD
		)

	def test_rate_limit(self):
		self.settings()
		with patch("crm.api.email_draft.SAVES_PER_MINUTE", 2):
			frappe.cache.delete_keys("crm_email_draft_saves")
			self.draft()
			self.draft()
			with self.assertRaises(frappe.RateLimitExceededError):
				self.save()

	def test_switched_off_refuses_saving_and_lists_nothing(self):
		self.settings()
		name = self.draft()
		self.settings(enable_email_drafts=0)
		with self.set_user(OWNER):
			self.assertEqual(list_drafts("CRM Lead", self.lead), [])
			self.assertEqual(my_drafts(), {"items": [], "total": 0})
			self.assertFalse(get_config()["enable_email_drafts"])
			with self.assertRaisesRegex(frappe.ValidationError, "switched off"):
				save_draft(make_draft_values(self.reference))
			# the own draft can still be deleted
			self.assertEqual(delete_draft(name), {"deleted": 1})

	def test_removed_settings_fields_count_as_default_off(self):
		self.settings(email_draft_retention_days=30)
		self.assertEqual(draft_settings().email_draft_retention_days, 30)
		for fieldname in ("enable_email_drafts", "email_draft_retention_days", "email_draft_autosave"):
			frappe.db.delete("Singles", {"doctype": SETTINGS, "field": fieldname})
		settings = draft_settings()
		self.assertEqual(settings.enable_email_drafts, 0)
		self.assertEqual(settings.email_draft_retention_days, 90)
		self.assertEqual(settings.email_draft_autosave, 1)
		with self.set_user(OWNER):
			self.assertFalse(get_config()["enable_email_drafts"])
			self.assertEqual(list_drafts("CRM Lead", self.lead), [])
			with self.assertRaisesRegex(frappe.ValidationError, "switched off"):
				save_draft(make_draft_values(self.reference))

	def test_settings_are_exposed_to_the_email_box_and_validated(self):
		self.settings(email_draft_autosave_seconds="30")
		with self.set_user(OWNER):
			config = get_config()
		self.assertEqual(
			config,
			{
				"enable_email_drafts": True,
				"email_draft_autosave": True,
				"email_draft_autosave_seconds": 30,
			},
		)
		doc = frappe.get_doc(SETTINGS)
		doc.email_draft_retention_days = 10
		doc.email_draft_expiry_warning_days = 10
		with self.assertRaisesRegex(frappe.ValidationError, "shorter"):
			doc.validate_email_drafts()
		doc.email_draft_retention_days = 0
		doc.validate_email_drafts()
		doc.email_draft_retention_days = -1
		with self.assertRaisesRegex(frappe.ValidationError, "negative"):
			doc.validate_email_drafts()

	def test_a_lead_draft_continued_on_its_deal_moves_to_the_deal(self):
		self.settings()
		deal = make_deal(OWNER, self.lead)
		first = self.save()
		with self.set_user(OWNER):
			moved = save_draft(
				make_draft_values(("CRM Deal", deal), content="<p>Now on the deal</p>"),
				name=first["name"],
				expected_modified=first["modified"],
			)
			self.assertEqual(moved["status"], "saved")
			self.assertEqual(list_drafts("CRM Deal", deal)[0]["name"], first["name"])
			self.assertFalse(list_drafts("CRM Deal", deal)[0]["related"])
			self.assertEqual(list_drafts("CRM Lead", self.lead), [])
		self.assertEqual(frappe.db.get_value(DRAFT, first["name"], "reference_doctype"), "CRM Deal")

	def test_a_draft_cannot_be_moved_to_a_record_the_user_may_not_email_on(self):
		self.settings()
		first = self.save()
		foreign = make_lead(owner=OTHER)
		with self.set_user(OWNER), self.assertRaises(frappe.PermissionError):
			save_draft(
				make_draft_values(("CRM Lead", foreign)),
				name=first["name"],
				expected_modified=first["modified"],
			)
		self.assertEqual(frappe.db.get_value(DRAFT, first["name"], "reference_name"), self.lead)


class TestEmailDraftRelatedLead(EmailDraftCase):
	def setUp(self):
		super().setUp()
		self.settings()
		self.deal = make_deal(OWNER, self.lead)
		self.lead_draft = self.draft(content="<p>Written on the lead</p>")
		self.deal_draft = self.draft(reference=("CRM Deal", self.deal), content="<p>Written on the deal</p>")

	def test_the_deal_lists_its_own_and_the_lead_drafts(self):
		with self.set_user(OWNER):
			items = list_drafts("CRM Deal", self.deal)
			only_own = list_drafts("CRM Deal", self.deal, include_related=False)
			lead_items = list_drafts("CRM Lead", self.lead)
		self.assertEqual(
			{i["name"]: i["related"] for i in items}, {self.deal_draft: False, self.lead_draft: True}
		)
		self.assertEqual([i["name"] for i in only_own], [self.deal_draft])
		# the lead never lists the drafts of the deal
		self.assertEqual([i["name"] for i in lead_items], [self.lead_draft])

	def test_the_lead_drafts_stay_hidden_when_the_user_may_not_read_the_lead(self):
		with self.set_user(OWNER):
			original = frappe.has_permission

			def no_lead(doctype, ptype=None, doc=None, *args, **kwargs):
				if doctype == "CRM Lead" and ptype == "read":
					return False
				return original(doctype, ptype, doc, *args, **kwargs)

			with patch("frappe.has_permission", no_lead):
				items = list_drafts("CRM Deal", self.deal)
		self.assertEqual([i["name"] for i in items], [self.deal_draft])


class TestEmailDraftPermissions(EmailDraftCase):
	def test_another_user_sees_and_changes_nothing(self):
		self.settings()
		name = self.draft()
		modified = frappe.db.get_value(DRAFT, name, "modified")
		# the other sales user is given access to the lead (an assignment), so only the owner rule keeps him out
		frappe.get_doc(
			{
				"doctype": "ToDo",
				"allocated_to": OTHER,
				"reference_type": "CRM Lead",
				"reference_name": self.lead,
				"description": "look",
			}
		).insert(ignore_permissions=True)
		with self.set_user(OTHER):
			self.assertTrue(frappe.has_permission("CRM Lead", "email", self.lead))
			self.assertEqual(list_drafts("CRM Lead", self.lead), [])
			self.assertEqual(my_drafts()["total"], 0)
			with self.assertRaises(frappe.PermissionError):
				get_draft(name)
			with self.assertRaises(frappe.PermissionError):
				save_draft(make_draft_values(self.reference), name=name, expected_modified=str(modified))
			with self.assertRaises(frappe.PermissionError):
				keep_draft(name)
			with self.assertRaises(frappe.PermissionError):
				delete_draft(name)
			with self.assertRaises(frappe.PermissionError):
				delete_drafts([name])
		self.assertTrue(frappe.db.exists(DRAFT, name))

	def test_rest_and_desk_routes_are_closed_too(self):
		self.settings()
		name = self.draft()
		other_lead = make_lead(owner=OTHER)
		with self.set_user(OTHER):
			self.assertEqual(frappe.get_list(DRAFT, pluck="name"), [])
			with self.assertRaises(frappe.PermissionError):
				frappe.get_doc(DRAFT, name).check_permission("read")
			self.assertFalse(frappe.client.get_value(DRAFT, "content", name))
			with self.assertRaises(frappe.PermissionError):
				frappe.delete_doc(DRAFT, name)
			# a forged owner does not put a draft into the other person's list: the draft is the caller's own
			forged = frappe.get_doc(
				{**make_draft_values(("CRM Lead", other_lead)), "doctype": DRAFT, "owner": OWNER}
			).insert()
			self.assertEqual(forged.owner, OTHER)
		self.assertEqual(frappe.db.get_value(DRAFT, forged.name, "owner"), OTHER)
		with self.set_user(OWNER):
			self.assertEqual(frappe.get_list(DRAFT, pluck="name"), [name])

	def test_a_user_without_the_right_on_the_lead_cannot_draft_on_it(self):
		self.settings()
		with self.set_user(OTHER):
			self.assertFalse(frappe.has_permission("CRM Lead", "read", self.lead))
			with self.assertRaises(frappe.PermissionError):
				list_drafts("CRM Lead", self.lead)
			with self.assertRaises(frappe.PermissionError):
				save_draft(make_draft_values(self.reference))

	def test_a_portal_user_is_refused_everywhere(self):
		self.settings()
		name = self.draft()
		with self.set_user(PORTAL):
			with self.assertRaises(frappe.PermissionError):
				list_drafts("CRM Lead", self.lead)
			with self.assertRaises(frappe.PermissionError):
				save_draft(make_draft_values(self.reference))
			with self.assertRaises(frappe.PermissionError):
				get_draft(name)
			with self.assertRaises(frappe.PermissionError):
				my_drafts()
			self.assertFalse(get_config()["enable_email_drafts"])

	def test_a_user_who_loses_the_right_no_longer_sees_the_own_draft_but_it_stays(self):
		self.settings()
		name = self.draft()
		# the owner is also assigned (a ToDo and a share) when a lead is made: everything is taken away
		frappe.db.set_value("CRM Lead", self.lead, "lead_owner", OTHER)
		frappe.db.delete("ToDo", {"reference_type": "CRM Lead", "reference_name": self.lead})
		frappe.db.delete("DocShare", {"share_doctype": "CRM Lead", "share_name": self.lead})
		with self.set_user(OWNER):
			self.assertEqual(my_drafts()["total"], 0)
			with self.assertRaises(frappe.PermissionError):
				get_draft(name)
		self.assertTrue(frappe.db.exists(DRAFT, name))

	def test_missing_record_and_wrong_doctype_look_like_no_access(self):
		self.settings()
		with self.set_user(OWNER):
			with self.assertRaises(frappe.PermissionError):
				save_draft(make_draft_values(("CRM Lead", "no-such-lead")))
			with self.assertRaises(frappe.PermissionError):
				save_draft(make_draft_values(("User", OWNER)))
			with self.assertRaises(frappe.PermissionError):
				get_draft("no-such-draft")

	def test_system_manager_may_delete_but_not_read(self):
		self.settings()
		name = self.draft()
		with self.set_user(SYSTEM_MANAGER):
			self.assertEqual(frappe.get_list(DRAFT, pluck="name"), [])
			with self.assertRaises(frappe.PermissionError):
				frappe.get_doc(DRAFT, name).check_permission("read")
			self.assertTrue(frappe.has_permission(DRAFT, "delete", doc=name))
			frappe.delete_doc(DRAFT, name)
		self.assertFalse(frappe.db.exists(DRAFT, name))

	def test_preview_cleanup_is_for_whoever_writes_the_settings(self):
		self.settings()
		for user in (SYSTEM_MANAGER, MANAGER):
			with self.set_user(user):
				self.assertTrue(preview_cleanup()["enabled"])
		with self.set_user(OWNER), self.assertRaises(frappe.PermissionError):
			preview_cleanup()


class TestSettingsPageAccess(EmailDraftCase):
	def test_only_whoever_writes_the_settings_sees_the_page(self):
		from crm.utils.settings_pages import collect_settings_access

		with self.set_user(OWNER):
			self.assertFalse(collect_settings_access()["Drafts"])
		for user in (MANAGER, SYSTEM_MANAGER):
			with self.set_user(user):
				self.assertTrue(collect_settings_access()["Drafts"])

	def test_the_page_has_no_role_name_built_in(self):
		from crm.utils import settings_pages

		self.assertNotIn("Drafts", settings_pages.BUILT_IN_PAGE_DOCTYPES)
		self.assertEqual(settings_pages.SETTINGS_MANAGER_DOCTYPE, "FCRM Settings")


class TestNotifyChoices(EmailDraftCase):
	def test_the_settings_page_gets_roles_and_users_to_pick_from(self):
		with self.set_user(MANAGER):
			choices = get_notify_choices()
		self.assertIn("Sales User", choices["roles"])
		self.assertIn(OWNER, [user["name"] for user in choices["users"]])
		self.assertNotIn(PORTAL, [user["name"] for user in choices["users"]])

	def test_only_whoever_writes_the_settings_gets_them(self):
		with self.set_user(OWNER), self.assertRaises(frappe.PermissionError):
			get_notify_choices()


class TestEmailDraftRecordsAndFiles(EmailDraftCase):
	def test_delete_is_idempotent_and_keeps_files(self):
		self.settings()
		file = make_private_file(OWNER, self.reference)
		name = self.draft(attachments=[{"file": file}])
		with self.set_user(OWNER):
			self.assertEqual(delete_draft(name), {"deleted": 1})
			self.assertEqual(delete_draft(name), {"deleted": 0})
			self.assertEqual(delete_drafts([name, "never-existed"]), {"deleted": 0})
		self.assertTrue(frappe.db.exists("File", file))

	def test_deleting_a_draft_leaves_no_feed_entry_behind(self):
		self.settings()
		name = self.draft()
		feed = {"comment_type": "Deleted", "reference_doctype": DRAFT}
		before = frappe.db.count("Comment", feed)
		with self.set_user(OWNER):
			delete_draft(name)
		self.assertEqual(frappe.db.count("Comment", feed), before)

	def test_deleting_the_lead_deletes_its_drafts_and_never_blocks(self):
		self.settings()
		file = make_private_file(OWNER, self.reference)
		name = self.draft(attachments=[{"file": file}])
		other = self.draft(user=MANAGER)
		frappe.delete_doc("CRM Lead", self.lead, force=True)
		self.assertFalse(frappe.db.exists(DRAFT, name))
		self.assertFalse(frappe.db.exists(DRAFT, other))
		self.assertFalse(frappe.db.exists("CRM Email Draft Attachment", {"parent": name}))

	def test_deleting_a_deal_deletes_its_drafts_and_never_blocks(self):
		self.settings()
		deal = make_deal(OWNER, self.lead)
		name = self.draft(reference=("CRM Deal", deal))
		lead_draft = self.draft()
		frappe.delete_doc("CRM Deal", deal, force=True)
		self.assertFalse(frappe.db.exists(DRAFT, name))
		self.assertTrue(frappe.db.exists(DRAFT, lead_draft))

	def test_renaming_the_record_moves_the_drafts(self):
		self.settings()
		name = self.draft()
		doc = frappe.get_doc("CRM Lead", self.lead)
		on_record_rename(doc, "after_rename", self.lead, "CRM-LEAD-RENAMED")
		self.assertEqual(frappe.db.get_value(DRAFT, name, "reference_name"), "CRM-LEAD-RENAMED")

	def test_a_real_rename_moves_the_drafts(self):
		self.settings()
		name = self.draft()
		new = frappe.rename_doc("CRM Lead", self.lead, f"{self.lead}-NEW", force=True)
		self.assertEqual(frappe.db.get_value(DRAFT, name, "reference_name"), new)

	def test_attachments_are_re_read_from_the_file_record(self):
		self.settings()
		mine = make_private_file(OWNER, self.reference)
		name = self.draft(attachments=[{"file": mine, "file_name": "forged.exe", "file_url": "/etc/passwd"}])
		row = frappe.get_doc(DRAFT, name).attachments[0]
		self.assertEqual(row.file, mine)
		self.assertEqual(row.file_url, frappe.db.get_value("File", mine, "file_url"))
		self.assertNotEqual(row.file_name, "forged.exe")
		self.assertEqual(row.is_private, 1)

	def test_missing_file_is_dropped_with_a_warning_and_resume_reports_it(self):
		self.settings()
		gone = make_private_file(OWNER, self.reference)
		kept = make_private_file(OWNER, self.reference)
		name = self.draft(attachments=[{"file": gone}, {"file": kept}])
		frappe.delete_doc("File", gone, force=True)
		with self.set_user(OWNER):
			draft = get_draft(name)
		self.assertEqual(draft["warnings"], ["attachment_missing"])
		self.assertEqual(
			[(a["file"], a["exists"]) for a in draft["attachments"]], [(gone, False), (kept, True)]
		)
		# a file deleted before the save is dropped and reported
		result = self.save(attachments=[{"file": gone}, {"file": kept}])
		self.assertEqual(result["status"], "saved")
		self.assertEqual(result["warnings"], ["attachment_missing"])
		self.assertEqual([r.file for r in frappe.get_doc(DRAFT, result["name"]).attachments], [kept])

	def test_a_file_of_someone_else_cannot_be_put_into_a_draft(self):
		self.settings()
		foreign = make_private_file(OTHER)
		with self.assertRaises(frappe.PermissionError):
			self.save(attachments=[{"file": foreign}])
		# a file already attached to the record may be used by anyone who can open the record
		shared = make_private_file(OTHER, self.reference)
		self.draft(attachments=[{"file": shared}])

	def test_resume_warns_about_a_missing_parent_mail_and_template(self):
		self.settings()
		name = self.draft(in_reply_to="no-such-communication", email_template="No Such Template")
		with self.set_user(OWNER):
			draft = get_draft(name)
		self.assertEqual(draft["warnings"], ["email_template_missing", "in_reply_to_missing"])
		self.assertIn("looking into it", draft["content"])

	def test_my_drafts_spans_records_newest_first(self):
		self.settings()
		second_lead = make_lead()
		older = self.draft()
		newer = self.draft(reference=("CRM Lead", second_lead))
		backdate_draft(older, 2)
		with self.set_user(OWNER):
			result = my_drafts()
			page = my_drafts(limit=1, start=1)
		self.assertEqual([i["name"] for i in result["items"]], [newer, older])
		self.assertIn(f"(#{second_lead})", result["items"][0]["title"])
		self.assertEqual(result["total"], 2)
		self.assertEqual([i["name"] for i in page["items"]], [older])

	def test_keep_restarts_the_expiry_clock_without_changing_the_version(self):
		self.settings(email_draft_retention_days=30)
		name = self.draft()
		backdate_draft(name, 20, expiry_warned_on=now_datetime())
		modified = str(frappe.db.get_value(DRAFT, name, "modified"))
		with self.set_user(OWNER):
			before = list_drafts("CRM Lead", self.lead)[0]
			kept = keep_draft(name)
			after = list_drafts("CRM Lead", self.lead)[0]
		self.assertTrue(before["expiring_soon"])
		self.assertFalse(after["expiring_soon"])
		self.assertEqual(kept["expires_on"], str(add_days(today(), 30)))
		self.assertEqual(str(frappe.db.get_value(DRAFT, name, "modified")), modified)
		self.assertIsNone(frappe.db.get_value(DRAFT, name, "expiry_warned_on"))

	def test_retention_zero_keeps_drafts_for_ever(self):
		self.settings(email_draft_retention_days=0)
		name = self.draft()
		backdate_draft(name, 5000)
		with self.set_user(OWNER):
			item = list_drafts("CRM Lead", self.lead)[0]
		self.assertEqual((item["expires_on"], item["expiring_soon"]), (None, False))


class TestSendPathIsUntouched(EmailDraftCase):
	def test_the_draft_feature_hooks_nothing_into_sending(self):
		"""The email box sends through core `make` and deletes the draft afterwards (contract: the send path is not
		touched). No hook of the app may put the draft code into the Communication or the send."""
		# only CRM's own hooks: other apps on the site may override the framework's mail endpoints
		hooked = [
			handler
			for events in (frappe.get_hooks("doc_events", app_name="crm").get("Communication") or {}).values()
			for handler in ([events] if isinstance(events, str) else events)
		]
		self.assertEqual([h for h in hooked if "email_draft" in h], [])
		self.assertEqual(
			[m for m in frappe.get_hooks("override_whitelisted_methods", app_name="crm") if "communication" in m], []
		)
