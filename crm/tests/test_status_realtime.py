from unittest.mock import patch

import frappe

from crm.tests import CRMTestCase

NAMES = ("ZZ Realtime Lead A", "ZZ Realtime Lead B")


def status_calls(publish):
	# Frappe publishes its own list_update / doc_update events through the same function
	return [call for call in publish.call_args_list if call.args and call.args[0] == "crm_statuses_updated"]


def events(publish):
	return [call.args[1]["doctype"] for call in status_calls(publish)]


def fail_only_for_status_event(event, *args, **kwargs):
	if event == "crm_statuses_updated":
		raise RuntimeError("redis down")


class TestStatusRealtime(CRMTestCase):
	def setUp(self):
		self.cleanup()
		self.addCleanup(self.cleanup)

	def cleanup(self):
		for name in NAMES:
			if frappe.db.exists("CRM Lead Status", name):
				frappe.delete_doc("CRM Lead Status", name, force=True)

	def make_status(self):
		return frappe.get_doc(
			{
				"doctype": "CRM Lead Status",
				"lead_status": NAMES[0],
				"color": "gray",
				"type": "Open",
				"position": 99,
			}
		).insert()

	def test_insert_rename_and_delete_publish_one_update_each(self):
		with patch("frappe.publish_realtime") as publish:
			status = self.make_status()
			self.assertEqual(events(publish), ["CRM Lead Status"])
			publish.reset_mock()

			frappe.rename_doc("CRM Lead Status", status.name, NAMES[1])
			self.assertIn("CRM Lead Status", events(publish))
			publish.reset_mock()

			frappe.delete_doc("CRM Lead Status", NAMES[1], force=True)
			self.assertEqual(events(publish), ["CRM Lead Status"])

	def test_event_goes_to_the_site_room_after_commit(self):
		with patch("frappe.publish_realtime") as publish:
			self.make_status()
		kwargs = status_calls(publish)[0].kwargs
		self.assertTrue(kwargs["after_commit"])
		self.assertTrue(kwargs["room"])

	def test_realtime_failure_does_not_block_saving_a_status(self):
		with (
			patch("frappe.publish_realtime", side_effect=fail_only_for_status_event),
			patch("frappe.log_error") as log_error,
		):
			status = self.make_status()
		self.assertTrue(frappe.db.exists("CRM Lead Status", status.name))
		log_error.assert_called()
