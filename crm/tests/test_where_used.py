"""A record that any Link or Dynamic Link field holds never looks unused (crm.api.where_used)."""

import frappe
from frappe.core.doctype.doctype.test_doctype import new_doctype

from crm.api.where_used import get_where_used
from crm.tests import CRMTestCase

STATUS_DOCTYPE = "CRM Lead Status"
STATUS = "ZZ Where Used"
# one DocType holds the status through its own Link field, two Dynamic Link fields and two child tables
HOLDER = "Test Where Used Holder"
LINK_ROW = "Test Where Used Link Row"
DYNAMIC_ROW = "Test Where Used Dynamic Row"


def link(fieldname, options, fieldtype="Link"):
	return {"label": fieldname, "fieldname": fieldname, "fieldtype": fieldtype, "options": options}


class TestWhereUsedLinks(CRMTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.addClassCleanup(drop_doctypes)
		drop_doctypes()
		dynamic = [link("ref_doctype", "DocType"), link("ref_name", "ref_doctype", "Dynamic Link")]
		new_doctype(LINK_ROW, istable=1, fields=[link("row_status", STATUS_DOCTYPE)]).insert()
		new_doctype(DYNAMIC_ROW, istable=1, fields=dynamic).insert()
		new_doctype(
			HOLDER,
			fields=[
				link("status", STATUS_DOCTYPE),
				link("from_doctype", "DocType"),
				link("from_status", "from_doctype", "Dynamic Link"),
				link("to_doctype", "DocType"),
				link("to_status", "to_doctype", "Dynamic Link"),
				link("link_rows", LINK_ROW, "Table"),
				link("dynamic_rows", DYNAMIC_ROW, "Table"),
			],
		).insert()

	def setUp(self):
		# inserting a DocType commits, so the rows of an earlier test can survive its rollback
		for doctype in (HOLDER, LINK_ROW, DYNAMIC_ROW):
			frappe.db.delete(doctype)
		if not frappe.db.exists(STATUS_DOCTYPE, STATUS):
			frappe.get_doc(
				{"doctype": STATUS_DOCTYPE, "lead_status": STATUS, "type": "Open", "color": "gray"}
			).insert()

	def holder(self, **values):
		return frappe.get_doc({"doctype": HOLDER, **values}).insert().name

	def holders(self):
		row = {r["doctype"]: r for r in get_where_used(STATUS_DOCTYPE, STATUS)["records"]}.get(HOLDER)
		return row and (row["count"], sorted(row["names"]))

	def test_each_way_of_holding_the_record_alone_is_counted(self):
		ways = {
			"link": {"status": STATUS},
			"first dynamic link": {"from_doctype": STATUS_DOCTYPE, "from_status": STATUS},
			"second dynamic link": {"to_doctype": STATUS_DOCTYPE, "to_status": STATUS},
			"child table with a link": {"link_rows": [{"row_status": STATUS}]},
			"child table with a dynamic link": {
				"dynamic_rows": [{"ref_doctype": STATUS_DOCTYPE, "ref_name": STATUS}]
			},
		}
		for way, values in ways.items():
			with self.subTest(way):
				name = self.holder(**values)
				self.assertEqual(self.holders(), (1, [name]))
				self.assertTrue(get_where_used(STATUS_DOCTYPE, STATUS)["in_use"])
				frappe.delete_doc(HOLDER, name)

	def test_all_ways_together_count_every_record_once(self):
		both = {"from_doctype": STATUS_DOCTYPE, "from_status": STATUS}
		both |= {"to_doctype": STATUS_DOCTYPE, "to_status": STATUS, "status": STATUS}
		both["link_rows"] = [{"row_status": STATUS}, {"row_status": STATUS}]
		names = [
			self.holder(**both),
			self.holder(status=STATUS),
			self.holder(to_doctype=STATUS_DOCTYPE, to_status=STATUS),
			self.holder(link_rows=[{"row_status": STATUS}]),
			self.holder(dynamic_rows=[{"ref_doctype": STATUS_DOCTYPE, "ref_name": STATUS}]),
		]
		self.assertEqual(self.holders(), (5, sorted(names)))
		fields = {r["doctype"]: r["fields"] for r in get_where_used(STATUS_DOCTYPE, STATUS)["records"]}
		self.assertEqual(fields[HOLDER], ["from_status", "ref_name", "row_status", "status", "to_status"])


def drop_doctypes():
	frappe.db.delete(STATUS_DOCTYPE, {"name": STATUS})
	for doctype in (HOLDER, LINK_ROW, DYNAMIC_ROW):
		if frappe.db.exists("DocType", doctype):
			frappe.db.delete(doctype)
			frappe.delete_doc("DocType", doctype, force=True)
	frappe.db.commit()
