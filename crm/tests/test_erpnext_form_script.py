import re

import frappe

from crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings import get_crm_form_script
from crm.patches.v1_0.add_icon_to_erpnext_form_script import SCRIPT_NAME, refresh_erpnext_form_script
from crm.patches.v1_0.say_erp_in_erpnext_form_script import execute as say_erp
from crm.tests import CRMTestCase

OLD_SCRIPT = get_crm_form_script().replace('\t\t\t\ticon: "lucide-file-text",\n', "")
CUSTOM_ICON_SCRIPT = get_crm_form_script().replace("lucide-file-text", "lucide-receipt")


class TestErpnextFormScript(CRMTestCase):
	def setUp(self):
		self.original = frappe.db.get_value(
			"CRM Form Script", SCRIPT_NAME, ["script", "is_standard"], as_dict=True
		)
		self.addCleanup(self.restore)
		if not self.original:
			frappe.get_doc(
				{
					"doctype": "CRM Form Script",
					"name": SCRIPT_NAME,
					"dt": "CRM Deal",
					"view": "Form",
					"script": OLD_SCRIPT,
					"enabled": 1,
					"is_standard": 1,
				}
			).insert()

	def restore(self):
		if self.original:
			frappe.db.set_value(
				"CRM Form Script",
				SCRIPT_NAME,
				{"script": self.original.script, "is_standard": self.original.is_standard},
			)
		elif frappe.db.exists("CRM Form Script", SCRIPT_NAME):
			frappe.delete_doc("CRM Form Script", SCRIPT_NAME, force=True)

	def store(self, script, is_standard=1):
		frappe.db.set_value("CRM Form Script", SCRIPT_NAME, {"script": script, "is_standard": is_standard})

	def stored_script(self):
		return frappe.db.get_value("CRM Form Script", SCRIPT_NAME, "script")

	def test_script_buttons_have_icons_and_every_toast_is_translated(self):
		script = get_crm_form_script()
		self.assertIn('icon: "lucide-file-text"', script)
		self.assertIn('icon: "lucide-user-round"', script)
		untranslated = re.findall(r"toast\.error\((?!e\.messages\[0\] \|\| __\(|__\()[^)]*\)", script)
		self.assertEqual(untranslated, [])
		self.assertEqual(len(re.findall(r"toast\.error\(", script)), 3)

	def test_patch_adds_icon_to_stored_standard_script(self):
		self.store(OLD_SCRIPT)
		self.assertTrue(refresh_erpnext_form_script())
		self.assertEqual(self.stored_script(), get_crm_form_script())

	def test_patch_is_idempotent(self):
		self.store(OLD_SCRIPT)
		refresh_erpnext_form_script()
		self.assertFalse(refresh_erpnext_form_script())
		self.assertEqual(self.stored_script(), get_crm_form_script())

	def test_patch_keeps_script_with_own_icon(self):
		self.store(CUSTOM_ICON_SCRIPT)
		self.assertFalse(refresh_erpnext_form_script())
		self.assertEqual(self.stored_script(), CUSTOM_ICON_SCRIPT)

	def test_patch_keeps_non_standard_script(self):
		self.store(OLD_SCRIPT, is_standard=0)
		self.assertFalse(refresh_erpnext_form_script())
		self.assertEqual(self.stored_script(), OLD_SCRIPT)

	def test_patch_without_stored_script_does_nothing(self):
		frappe.delete_doc("CRM Form Script", SCRIPT_NAME, force=True)
		self.assertFalse(refresh_erpnext_form_script())

	def test_patch_replaces_the_product_name_in_the_toasts_of_a_stored_standard_script(self):
		old = get_crm_form_script().replace("quotation in ERP", "quotation in ERPNext")
		old = old.replace("Error log in ERP", "Error log in ERPNext").replace(
			"error log in ERP", "error log in ERPNext"
		).replace("link from ERP.", "link from ERPNext.")
		self.assertNotEqual(old, get_crm_form_script())

		self.store(old)
		say_erp()
		self.assertEqual(self.stored_script(), get_crm_form_script())

		self.store(old, is_standard=0)
		say_erp()
		self.assertEqual(self.stored_script(), old)
