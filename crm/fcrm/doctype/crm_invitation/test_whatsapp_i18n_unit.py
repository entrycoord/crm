"""The alert of a WhatsApp reply: the record type is translated, the redirect identifiers are not."""

from unittest.mock import patch

from crm.api import reply_alerts
from crm.fcrm.doctype.crm_notification import crm_notification
from crm.tests import CRMTestCase


class WhatsAppTranslationTest(CRMTestCase):
	def test_translated_display_does_not_change_redirect_identifier(self):
		sent = []
		translations = {"lead": "érdeklődő"}
		with (
			patch.object(crm_notification, "_", lambda text: translations.get(text, text)),
			patch.object(reply_alerts, "is_unattended", lambda: False),
			patch.object(reply_alerts, "recipients", lambda *args: ["person@example.test"]),
			patch.object(reply_alerts, "get_record_title", lambda *args: "<LEAD-1>"),
			patch.object(reply_alerts, "notify_user", sent.append),
		):
			reply_alerts.alert_assignees(
				"CRM Lead",
				"<LEAD-1>",
				reply_alerts.Reply("WhatsApp", "WA Message", "MSG-1", "Sender"),
			)
		self.assertIn("érdeklődő", sent[0]["notification_text"])
		self.assertIn("&lt;LEAD-1&gt;", sent[0]["notification_text"])
		self.assertEqual(sent[0]["redirect_to_doctype"], "CRM Lead")
		self.assertEqual(sent[0]["redirect_to_docname"], "<LEAD-1>")
