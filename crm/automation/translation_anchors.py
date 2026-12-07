# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Literal anchors for the text the Automation Flow editor shows from Python registrations.

The CRM registers its actions, parameters, events and relationships with plain English class
attributes (`label = "Adjust Lead Score"`), which the translation extractor does not read. The
editor translates them in the browser (`translateCapabilities`), so each text needs a
`_("...")` literal somewhere the extractor looks. This function is never called.

`crm/tests/test_automation_translation_anchors.py` compares this file with the live
registry: a new action, parameter or event added without an anchor here fails the test.
"""

from frappe import _


def automation_translation_anchors():
	_("Adjust Lead Score")
	_("Add to or subtract from a Lead's score.")
	_("Maximum Score")
	_("Minimum Score")
	_("Set Lead Temperature")
	_("Mark a Lead Cold, Warm or Hot.")
	_("Temperature")
	_("Convert Lead to Deal")
	_("Convert a qualified Lead into a Deal.")
	_("If Already Converted")
	_("Return Existing")
	_("Existing Contact")
	_("Existing Organization")
	_("Deal Field Overrides")
	_("Email the Lead or Deal")
	_("Send an email to the record's own address.")
	_("Leave empty to send from the default outgoing account.")
	_("Notify in CRM")
	_("Send an in-app notification to CRM's notification bell.")
	_("The line shown in the notification list.")
	_("We emailed the prospect")
	_("The prospect replied")
	_("Lead was qualified")
	_("Lead became a deal")
	_("Deal changed stage")
	_("Deal was won")
	_("Deal was lost")
	_("Task went overdue")
	_("This email thread")
	_("This lead or deal")
	_("This record")
	_("Linked Lead or Deal")
	_("Communications")
	_("Customer in ERP")
	_("Platform Customize")
	_("Amount")
	_("Reason")
	_("Cold")
	_("Warm")
	_("Hot")
	_("Fail")
	_("Email Template")
	_("Send as")
	_("Subject")
	_("Message")
	_("Recipients")
	_("Notification")
	_("Contacts")
	_("Deals")
	_("Tasks")
