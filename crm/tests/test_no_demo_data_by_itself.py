from unittest.mock import patch

import frappe

from crm.demo.api import DEMO_DISCARDED_KEY, DEMO_STATE_KEY
from crm.tests import CRMTestCase
from crm.www.crm import get_context


class TestNoDemoDataByItself(CRMTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		# upstream seeds only while the guided setup is pending and no demo data was made or discarded yet
		frappe.db.set_single_value("FCRM Settings", "setup_completed", 0)
		frappe.db.set_default(DEMO_STATE_KEY, None)
		frappe.db.set_default(DEMO_DISCARDED_KEY, None)

	def tearDown(self):
		frappe.db.rollback()

	def test_first_visit_during_guided_setup_creates_no_user_and_no_lead(self):
		users, leads = frappe.db.count("User"), frappe.db.count("CRM Lead")

		with (
			# the page load commits, which would outlive the test
			patch.object(frappe.db, "commit"),
			patch.object(frappe, "enqueue", side_effect=lambda method, **kwargs: method()) as enqueue,
		):
			get_context()

		enqueue.assert_not_called()
		self.assertEqual(frappe.db.count("User"), users)
		self.assertEqual(frappe.db.count("CRM Lead"), leads)
