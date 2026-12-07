"""The protected retention job of email drafts (contract section 5): warn before deleting, log first, all or nothing,
notify one summary, never touch a File.

Runs on test.localhost only (`python3 dev.py test crm crm.tests.test_email_draft_cleanup`). Every test rolls back.
"""

import json
from unittest.mock import patch

import frappe
from frappe.utils import add_days, now_datetime

from crm.extends import email_draft as job
from crm.extends.email_draft import LOG, cleanup_expired_drafts, delete_planned, plan_cleanup
from crm.tests.email_draft_helpers import (
	DRAFT,
	MANAGER,
	ON,
	OTHER,
	OWNER,
	SETTINGS,
	SYSTEM_MANAGER,
	EmailDraftCase,
	backdate_draft,
	make_private_file,
	make_user,
)

NOTIFIED = "crm-draft-notified@example.com"
NOTICE_SUBJECT = "Email draft cleanup%"
RETENTION = 30
WARNING = 7


class TestEmailDraftCleanup(EmailDraftCase):
	def setUp(self):
		super().setUp()
		make_user(NOTIFIED, ["Sales User"])
		frappe.db.delete(LOG)
		frappe.db.delete("Notification Log", {"subject": ["like", NOTICE_SUBJECT]})
		self.settings(email_draft_retention_days=RETENTION, email_draft_expiry_warning_days=WARNING)
		self.set_notified(users=[NOTIFIED], roles=[])
		# the other sales user gets access to the lead (an assignment) so that he can draft on it too
		frappe.get_doc(
			{
				"doctype": "ToDo",
				"allocated_to": OTHER,
				"reference_type": "CRM Lead",
				"reference_name": self.lead,
				"description": "share",
			}
		).insert(ignore_permissions=True)

	@staticmethod
	def set_notified(users: list[str], roles: list[str]) -> None:
		"""Rows of the two Table MultiSelect fields, written directly (no side effects of saving the settings)."""
		frappe.db.delete("CRM Email Draft Notify User", {"parent": SETTINGS})
		frappe.db.delete("CRM Email Draft Notify Role", {"parent": SETTINGS})
		for doctype, fieldname, key, values in (
			("CRM Email Draft Notify User", "email_draft_notify_users", "user", users),
			("CRM Email Draft Notify Role", "email_draft_notify_roles", "role", roles),
		):
			for index, value in enumerate(values, start=1):
				frappe.get_doc(
					{
						"doctype": doctype,
						"parent": SETTINGS,
						"parenttype": SETTINGS,
						"parentfield": fieldname,
						"idx": index,
						key: value,
					}
				).insert(ignore_permissions=True)

	def aged(self, age: float, user: str = OWNER, warned_days_ago: float | None = None, **values) -> str:
		"""A draft last changed `age` days ago, optionally warned `warned_days_ago` days ago."""
		name = self.draft(user=user, **values)
		extra = {}
		if warned_days_ago is not None:
			extra["expiry_warned_on"] = add_days(now_datetime(), -warned_days_ago)
		backdate_draft(name, age, **extra)
		return name

	@staticmethod
	def notices(fields=None, **filters):
		"""The cleanup notifications, with or without the link to the log (found by subject)."""
		return frappe.get_all(
			"Notification Log", {"subject": ["like", NOTICE_SUBJECT], **filters}, fields or ["for_user"]
		)

	@staticmethod
	def names(items: list[dict]) -> set[str]:
		return {item["name"] for item in items}

	def empty_out(self, name: str, age: float) -> None:
		"""What the composer leaves when the person deleted the text, `age` days ago."""
		frappe.db.set_value(DRAFT, name, "content", "<p></p>", update_modified=False)
		backdate_draft(name, age)

	def test_off_does_nothing_and_plans_nothing(self):
		name = self.aged(RETENTION + 5)
		self.settings(enable_email_drafts=0)
		self.assertFalse(plan_cleanup()["enabled"])
		cleanup_expired_drafts()
		self.assertTrue(frappe.db.exists(DRAFT, name))
		self.assertEqual(frappe.db.count(LOG), 0)

	def test_the_job_is_scheduled_daily(self):
		self.assertIn(
			"crm.extends.email_draft.cleanup_expired_drafts", frappe.get_hooks("scheduler_events")["daily"]
		)

	def test_plan_sorts_drafts_by_age(self):
		fresh = self.aged(1)
		entering = self.aged(RETENTION - 3)
		expired_unwarned = self.aged(RETENTION + 2)
		expired_warned = self.aged(RETENTION + 2, warned_days_ago=1)
		warned_today = self.aged(RETENTION + 2, warned_days_ago=0)
		plan = plan_cleanup()
		self.assertEqual(self.names(plan["to_delete"]), {expired_warned})
		self.assertEqual(self.names(plan["warned"]), {entering, expired_unwarned})
		self.assertEqual(plan["kept_by_rule"], 1)
		self.assertNotIn(fresh, self.names(plan["to_delete"]) | self.names(plan["warned"]))
		self.assertNotIn(warned_today, self.names(plan["to_delete"]))
		self.assertEqual({i["name"]: i["reason"] for i in plan["to_delete"]}[expired_warned], "expired")

	def test_a_warning_older_than_the_last_change_does_not_count(self):
		# warned long ago, then the person edited the draft and let it age again
		name = self.aged(RETENTION + 2, warned_days_ago=RETENTION + 20)
		plan = plan_cleanup()
		self.assertEqual(plan["to_delete"], [])
		self.assertEqual(self.names(plan["warned"]), {name})

	def test_without_a_warning_period_expired_drafts_are_deleted_at_once(self):
		self.settings(email_draft_expiry_warning_days=0, email_draft_retention_days=RETENTION)
		name = self.aged(RETENTION + 1)
		self.assertEqual(self.names(plan_cleanup()["to_delete"]), {name})

	def test_retention_zero_keeps_everything_but_empty_drafts(self):
		self.settings(email_draft_retention_days=0)
		old = self.aged(4000)
		empty = self.draft()
		self.empty_out(empty, age=2)
		plan = plan_cleanup()
		self.assertEqual(self.names(plan["to_delete"]), {empty})
		self.assertEqual(plan["to_delete"][0]["reason"], "empty")
		self.assertEqual(plan["warned"], [])
		self.assertNotIn(old, self.names(plan["to_delete"]))

	def test_empty_drafts_wait_one_day_and_an_attachment_makes_them_worth_keeping(self):
		file = make_private_file(OWNER, self.reference)
		young = self.draft()
		self.empty_out(young, age=0.2)
		old = self.draft()
		self.empty_out(old, age=1.5)
		with_file = self.draft(attachments=[{"file": file}])
		frappe.db.set_value(DRAFT, with_file, "content", "", update_modified=False)
		backdate_draft(with_file, 3)
		self.assertEqual(self.names(plan_cleanup()["to_delete"]), {old})

	def test_an_empty_draft_goes_the_same_way_as_the_others_logged_and_without_a_warning(self):
		empty = self.draft()
		self.empty_out(empty, age=2)
		cleanup_expired_drafts()
		self.assertFalse(frappe.db.exists(DRAFT, empty))
		log = frappe.get_doc(LOG, frappe.db.get_value(LOG, {}, "name"))
		self.assertEqual(
			(log.status, log.empty_count, log.deleted_count, log.warned_count), ("Done", 1, 1, 0)
		)
		self.assertEqual(json.loads(log.details)["to_delete"][0]["reason"], "empty")

	def test_a_run_logs_first_deletes_keeps_files_and_the_deleted_document_and_notifies(self):
		file = make_private_file(OWNER, self.reference)
		doomed = self.aged(
			RETENTION + 2, warned_days_ago=1, attachments=[{"file": file}], content="<p>Precious text</p>"
		)
		soon = self.aged(RETENTION - 2, user=OTHER)
		cleanup_expired_drafts()

		self.assertFalse(frappe.db.exists(DRAFT, doomed))
		self.assertTrue(frappe.db.exists(DRAFT, soon))
		self.assertIsNotNone(frappe.db.get_value(DRAFT, soon, "expiry_warned_on"))
		self.assertTrue(frappe.db.exists("File", file))
		deleted_copy = frappe.db.get_value(
			"Deleted Document", {"deleted_doctype": DRAFT, "deleted_name": doomed}, "data"
		)
		self.assertIn("Precious text", deleted_copy)

		log = frappe.get_doc(LOG, frappe.db.get_value(LOG, {}, "name"))
		self.assertEqual(
			(log.status, log.deleted_count, log.expired_count, log.empty_count, log.warned_count),
			("Done", 1, 1, 0, 1),
		)
		details = json.loads(log.details)
		self.assertEqual([i["name"] for i in details["to_delete"]], [doomed])
		self.assertEqual(details["to_delete"][0]["owner"], OWNER)
		self.assertEqual(details["to_delete"][0]["reference_name"], self.lead)
		self.assertEqual([i["name"] for i in details["warned"]], [soon])
		self.assertEqual(log.notified, NOTIFIED)

		notice = self.notices(["for_user", "subject", "email_content"])
		self.assertEqual([n.for_user for n in notice], [NOTIFIED])
		self.assertIn("1 deleted, 1 will expire", notice[0].subject)
		self.assertIn(OWNER, notice[0].email_content)
		self.assertIn(OTHER, notice[0].email_content)

	def test_the_log_is_written_before_the_deletion(self):
		"""When the deletion dies half way the plan is already in the log (and committed outside of tests)."""
		seen = {}
		real = job.delete_planned

		def look_then_delete(items):
			seen["log_rows"] = frappe.db.count(LOG)
			seen["status"] = frappe.db.get_value(LOG, {}, "status")
			return real(items)

		self.aged(RETENTION + 2, warned_days_ago=1)
		with patch.object(job, "delete_planned", look_then_delete):
			cleanup_expired_drafts()
		self.assertEqual(seen, {"log_rows": 1, "status": "Planned"})

	def test_one_summary_not_one_message_per_draft(self):
		for _ in range(4):
			self.aged(RETENTION + 2, warned_days_ago=1)
		cleanup_expired_drafts()
		self.assertEqual(len(self.notices()), 1)
		self.assertEqual(frappe.db.get_value(LOG, {}, "deleted_count"), 4)

	def test_roles_in_the_settings_are_told_too(self):
		self.set_notified(users=[], roles=["System Manager"])
		self.aged(RETENTION + 2, warned_days_ago=1)
		cleanup_expired_drafts()
		self.assertIn(SYSTEM_MANAGER, {n.for_user for n in self.notices()})

	def test_a_failure_deletes_nothing_logs_the_error_and_tells_the_system_managers(self):
		self.set_notified(users=[], roles=[])
		real_delete = frappe.delete_doc

		def delete_one_then_break(doctype, name, *args, **kwargs):
			real_delete(doctype, name, *args, **kwargs)
			raise RuntimeError("disk on fire")

		first = self.aged(RETENTION + 2, warned_days_ago=1)
		second = self.aged(RETENTION + 2, warned_days_ago=1)
		soon = self.aged(RETENTION - 2)
		with (
			patch.object(job.frappe, "delete_doc", delete_one_then_break),
			patch.object(job.frappe, "log_error") as log_error,
		):
			cleanup_expired_drafts()

		self.assertTrue(frappe.db.exists(DRAFT, first))
		self.assertTrue(frappe.db.exists(DRAFT, second))
		# the warning mark of the failed run was rolled back with the rest
		self.assertIsNone(frappe.db.get_value(DRAFT, soon, "expiry_warned_on"))
		self.assertFalse(
			frappe.db.exists("Deleted Document", {"deleted_doctype": DRAFT, "deleted_name": first})
		)
		log = frappe.get_doc(LOG, frappe.db.get_value(LOG, {}, "name"))
		self.assertEqual((log.status, log.deleted_count, log.warned_count), ("Failed", 0, 0))
		self.assertIn("disk on fire", log.error)
		log_error.assert_called_once()
		told = {n.for_user for n in self.notices()}
		self.assertIn(SYSTEM_MANAGER, told)
		self.assertNotIn(NOTIFIED, told)
		self.assertIn(SYSTEM_MANAGER, log.notified)

	def test_a_failure_while_planning_the_warning_marks_deletes_nothing_either(self):
		doomed = self.aged(RETENTION + 2, warned_days_ago=1)
		soon = self.aged(RETENTION - 2)
		real_set_value = frappe.db.set_value

		def break_on_warning(doctype, name, fieldname=None, *args, **kwargs):
			if fieldname == "expiry_warned_on":
				raise RuntimeError("cannot mark")
			return real_set_value(doctype, name, fieldname, *args, **kwargs)

		with (
			patch.object(job.frappe.db, "set_value", break_on_warning),
			patch.object(job.frappe, "log_error"),
		):
			cleanup_expired_drafts()
		self.assertTrue(frappe.db.exists(DRAFT, doomed))
		self.assertIsNone(frappe.db.get_value(DRAFT, soon, "expiry_warned_on"))
		self.assertEqual(frappe.db.get_value(LOG, {}, "status"), "Failed")

	def test_nobody_named_is_recorded_in_the_log(self):
		self.set_notified(users=[], roles=[])
		name = self.aged(RETENTION + 2, warned_days_ago=1)
		cleanup_expired_drafts()
		self.assertFalse(frappe.db.exists(DRAFT, name))
		log = frappe.get_doc(LOG, frappe.db.get_value(LOG, {}, "name"))
		self.assertEqual(log.status, "Done")
		self.assertEqual(log.notified, "Nobody is named in the settings.")
		self.assertEqual(self.notices(), [])

	def test_a_draft_saved_after_the_plan_is_not_deleted(self):
		name = self.aged(RETENTION + 2, warned_days_ago=1)
		plan = plan_cleanup()
		self.assertEqual(self.names(plan["to_delete"]), {name})
		# the person saves it between the plan and the deletion
		frappe.db.set_value(DRAFT, name, "content", "<p>Still working</p>")
		self.assertEqual(delete_planned(plan["to_delete"]), [])
		self.assertTrue(frappe.db.exists(DRAFT, name))

	def test_the_per_owner_counts_follow_what_was_really_deleted(self):
		real_delete_planned = job.delete_planned
		names: list[str] = []

		def one_is_saved_meanwhile(items):
			# the second draft of OTHER is saved between the plan and the deletion: skipped, not counted
			frappe.db.set_value(DRAFT, names[1], "content", "<p>Still here</p>")
			return real_delete_planned(items)

		names += [self.aged(RETENTION + 2, user=OTHER, warned_days_ago=1) for _ in range(2)]
		names.append(self.aged(RETENTION + 2, user=OWNER, warned_days_ago=1))
		with patch.object(job, "delete_planned", one_is_saved_meanwhile):
			cleanup_expired_drafts()

		log = frappe.get_doc(LOG, frappe.db.get_value(LOG, {}, "name"))
		self.assertTrue(frappe.db.exists(DRAFT, names[1]))
		self.assertFalse(frappe.db.exists(DRAFT, names[0]))
		self.assertFalse(frappe.db.exists(DRAFT, names[2]))
		self.assertEqual(log.deleted_count, 2)
		body = self.notices(["email_content"])[0].email_content
		self.assertIn(f"{OWNER}: 1", body)
		self.assertIn(f"{OTHER}: 1", body)

	def test_the_log_link_goes_only_to_people_who_may_open_the_log(self):
		self.set_notified(users=[NOTIFIED, MANAGER], roles=[])
		self.aged(RETENTION + 2, warned_days_ago=1)
		cleanup_expired_drafts()
		notices = {n.for_user: n for n in self.notices(["for_user", "document_type", "document_name"])}
		self.assertEqual(set(notices), {NOTIFIED, MANAGER})
		self.assertEqual(notices[MANAGER].document_type, LOG)
		self.assertFalse(notices[NOTIFIED].document_type)
		self.assertFalse(notices[NOTIFIED].document_name)

	def test_nothing_to_do_writes_no_log(self):
		self.aged(2)
		cleanup_expired_drafts()
		self.assertEqual(frappe.db.count(LOG), 0)
		self.assertEqual(self.notices(), [])

	def test_a_dry_run_changes_nothing(self):
		name = self.aged(RETENTION + 2)
		plan = plan_cleanup()
		self.assertEqual(self.names(plan["warned"]), {name})
		self.assertIsNone(frappe.db.get_value(DRAFT, name, "expiry_warned_on"))
		self.assertEqual(frappe.db.count(LOG), 0)

	def test_a_job_that_was_down_for_weeks_warns_first_and_deletes_on_a_later_run(self):
		name = self.aged(RETENTION + 40)
		cleanup_expired_drafts()
		self.assertTrue(frappe.db.exists(DRAFT, name), "the first run only warns")
		self.assertIsNotNone(frappe.db.get_value(DRAFT, name, "expiry_warned_on"))
		# the warning is a day old: the next run deletes
		frappe.db.set_value(
			DRAFT, name, "expiry_warned_on", add_days(now_datetime(), -1), update_modified=False
		)
		cleanup_expired_drafts()
		self.assertFalse(frappe.db.exists(DRAFT, name))

	def test_the_list_cap_keeps_counts_exact(self):
		with patch.object(job, "DETAIL_LIMIT", 1):
			for _ in range(3):
				self.aged(RETENTION + 2, warned_days_ago=1)
			cleanup_expired_drafts()
		log = frappe.get_doc(LOG, frappe.db.get_value(LOG, {}, "name"))
		self.assertEqual(log.deleted_count, 3)
		self.assertEqual(len(json.loads(log.details)["to_delete"]), 1)

	def test_a_removed_settings_field_does_not_break_the_job(self):
		name = self.aged(RETENTION + 2, warned_days_ago=1)
		frappe.db.delete("Singles", {"doctype": SETTINGS, "field": "email_draft_retention_days"})
		# retention falls back to its default (90 days): nothing is due, nothing is lost
		cleanup_expired_drafts()
		self.assertTrue(frappe.db.exists(DRAFT, name))
		self.assertEqual(ON["email_draft_retention_days"], 90)
