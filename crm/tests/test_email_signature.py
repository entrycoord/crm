import email
from unittest.mock import patch

import frappe
from frappe.core.doctype.communication.email import make

from crm.api import signature
from crm.api.signature import (
	MARKER_ATTRIBUTE,
	add_signature,
	core_like_fallback,
	get_signature_preview,
	is_signed,
	normalize_mode,
	sign_communication,
)
from crm.automation.actions import SendEmailToRecord
from crm.tests import CRMTestCase

ACCOUNT = "CRM Sig Test Account"
OTHER_ACCOUNT = "CRM Sig Test Other"
ACCOUNT_SIGNATURE = "<p>Sales team of the account</p>"
OWN_SIGNATURE = "<p>Kind regards, Administrator</p>"
CUSTOMER = "crm-sig-customer@example.com"
PROVIDER = "crm.tests.test_email_signature.provider_with_opinion"
BROKEN_PROVIDER = "crm.tests.test_email_signature.provider_that_raises"
QUIET_PROVIDER = "crm.tests.test_email_signature.provider_without_opinion"


def provider_with_opinion(**kwargs):
	provider_with_opinion.calls.append(kwargs)
	return {
		"html": "<p>From the provider</p>",
		"source": "template",
		"label": "Provider label",
		"warning": None,
		"show_preview": False,
	}


provider_with_opinion.calls = []


def provider_without_opinion(**kwargs):
	return None


def provider_that_raises(**kwargs):
	raise RuntimeError("provider is broken")


def hooks_with(*paths):
	real = frappe.get_hooks

	def get_hooks(hook=None, *args, **kwargs):
		if hook == "email_signature_provider":
			return list(paths)
		return real(hook, *args, **kwargs)

	return patch("frappe.get_hooks", get_hooks)


class TestCRMEmailSignature(CRMTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		provider_with_opinion.calls.clear()
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(frappe.set_user, "Administrator")
		self.addCleanup(self.reset_request)
		# A site that routes outgoing mail by rules, or signs it by its own rule (another app), would change these mails
		try:
			from platform_customize.email_routing import routing
		except ImportError:
			routing = None
		if routing:
			no_routing = patch.object(routing, "active_settings", return_value=None)
			no_routing.start()
			self.addCleanup(no_routing.stop)
		try:
			from platform_customize.email_signature import enforce
		except ImportError:
			enforce = None
		if enforce:
			# the signature rule of platform_customize, switched on in the site data, signs in its own before_insert
			no_rule = patch.object(enforce, "active_settings", return_value=None)
			no_rule.start()
			self.addCleanup(no_rule.stop)
		no_provider = hooks_with()
		no_provider.start()
		self.addCleanup(no_provider.stop)
		self.set_own_signature(OWN_SIGNATURE)
		for name, text, add in ((ACCOUNT, ACCOUNT_SIGNATURE, 1), (OTHER_ACCOUNT, "<p>Not wanted</p>", 0)):
			if not frappe.db.exists("Email Account", name):
				frappe.get_doc(
					{
						"doctype": "Email Account",
						"email_account_name": name,
						"email_id": f"{name.lower().replace(' ', '-')}@example.com",
						"enable_outgoing": 1,
						"no_smtp_authentication": 1,
						"smtp_server": "localhost",
						"signature": text,
						"add_signature": add,
					}
				).insert(ignore_permissions=True)
		self.account_address = frappe.db.get_value("Email Account", ACCOUNT, "email_id")
		self.other_address = frappe.db.get_value("Email Account", OTHER_ACCOUNT, "email_id")
		self.lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Signature", "email": CUSTOMER}
		).insert(ignore_permissions=True)

	@staticmethod
	def reset_request():
		frappe.form_dict.pop("signature_mode", None)
		frappe.flags.pop("email_signature_context", None)

	@staticmethod
	def set_own_signature(html):
		frappe.db.set_value("User", "Administrator", "email_signature", html)
		frappe.clear_document_cache("User", "Administrator")

	def send(self, mode="default", sender=None, content="<p>Hello</p>", **kwargs):
		"""The composer's request: core `make` with `signature_mode` in the request arguments."""
		if mode is not None:
			frappe.form_dict["signature_mode"] = mode
		return make(
			doctype="CRM Lead",
			name=self.lead.name,
			subject="Offer",
			content=content,
			recipients=CUSTOMER,
			sender=sender or self.account_address,
			send_email=1,
			**kwargs,
		)["name"]

	def content_of(self, communication):
		return frappe.db.get_value("Communication", communication, "content")

	def count(self, html):
		return html.count(f'{MARKER_ATTRIBUTE}="')

	def sent_message(self, communication):
		queued = frappe.db.get_value("Email Queue", {"communication": communication}, "message")
		message = email.message_from_string(queued)
		return "".join(
			part.get_payload(decode=True).decode()
			for part in message.walk()
			if part.get_content_type() == "text/html"
		)

	def test_normalize_mode(self):
		self.assertEqual(normalize_mode(" Own "), "default")
		self.assertEqual(normalize_mode("USER"), "user")
		self.assertEqual(normalize_mode(None), "default")

	def test_default_mode_prefers_own_signature(self):
		result = core_like_fallback(sender=self.account_address)
		self.assertEqual((result["source"], result["html"]), ("user", OWN_SIGNATURE))
		self.assertTrue(result["show_preview"])

	def test_default_mode_uses_the_account_of_the_sender_without_an_own_signature(self):
		self.set_own_signature("<p></p>")
		result = core_like_fallback(sender=self.account_address)
		self.assertEqual((result["source"], result["html"]), ("account", ACCOUNT_SIGNATURE))
		self.assertIn(ACCOUNT, result["label"])

	def test_account_without_add_signature_gives_none_and_never_another_accounts(self):
		self.set_own_signature(None)
		self.assertEqual(core_like_fallback(sender=self.other_address)["source"], "none")

	def test_modes(self):
		kwargs = {"sender": self.account_address}
		self.assertEqual(core_like_fallback(mode="user", **kwargs)["html"], OWN_SIGNATURE)
		self.assertEqual(core_like_fallback(mode="account", **kwargs)["html"], ACCOUNT_SIGNATURE)
		self.assertEqual(core_like_fallback(mode="none", **kwargs)["source"], "none")
		self.assertEqual(core_like_fallback(mode="nonsense", **kwargs)["html"], OWN_SIGNATURE)

	def test_the_chosen_email_account_beats_the_sender(self):
		self.set_own_signature(None)
		result = core_like_fallback(email_account=ACCOUNT, sender=self.other_address)
		self.assertEqual(result["html"], ACCOUNT_SIGNATURE)

	def test_missing_account_or_user_does_not_break(self):
		self.set_own_signature(None)
		self.assertEqual(core_like_fallback(email_account="No such account")["source"], "none")
		self.assertEqual(
			core_like_fallback(user="nobody@nowhere.example", sender=self.other_address)["source"], "none"
		)

	def test_provider_with_an_opinion_wins_and_gets_the_arguments(self):
		with hooks_with(PROVIDER):
			result = signature.resolve_signature(mode="account", sender=self.account_address)
		self.assertEqual(result["source"], "template")
		self.assertEqual(provider_with_opinion.calls[0]["mode"], "account")

	def test_without_a_provider_or_with_a_quiet_or_broken_one_the_fork_signs_alone(self):
		for hooks in ((), (QUIET_PROVIDER,), (BROKEN_PROVIDER,)):
			with hooks_with(*hooks):
				result = signature.resolve_signature(sender=self.account_address)
			self.assertEqual(result["html"], OWN_SIGNATURE, hooks)

	def test_signature_goes_before_the_quoted_mail_once(self):
		quoted = '<p>Thanks</p><p class="reply-to-content"></p><blockquote><p>Earlier</p></blockquote>'
		signed = add_signature(quoted, {"html": OWN_SIGNATURE, "source": "user"})
		self.assertEqual(self.count(signed), 1)
		self.assertLess(signed.index("Kind regards"), signed.index("blockquote"))
		self.assertEqual(add_signature(signed, {"html": OWN_SIGNATURE, "source": "user"}), signed)

	def test_no_signature_leaves_the_content(self):
		self.assertEqual(add_signature("<p>Hi</p>", {"html": "", "source": "none"}), "<p>Hi</p>")

	def test_signature_pasted_into_the_body_or_without_marker_is_not_doubled(self):
		body = f"<p>Hi</p><br>{OWN_SIGNATURE}"
		self.assertTrue(is_signed(body, [OWN_SIGNATURE]))
		self.assertEqual(add_signature(body, {"html": OWN_SIGNATURE, "source": "user"}, OWN_SIGNATURE), body)

	def test_signature_inside_the_quoted_mail_does_not_count(self):
		quoted = f"<p>Hi</p><blockquote><p>Earlier</p>{OWN_SIGNATURE}</blockquote>"
		self.assertFalse(is_signed(quoted, [OWN_SIGNATURE]))

	def test_composer_mail_is_signed_once_in_the_log_and_the_sent_message(self):
		communication = self.send()
		self.assertEqual(self.count(self.content_of(communication)), 1)
		self.assertIn("Kind regards, Administrator", self.sent_message(communication))
		self.assertEqual(self.count(self.sent_message(communication)), 1)

	def test_a_raw_html_template_mail_is_signed_unless_the_template_says_none(self):
		frappe.get_doc(
			{
				"doctype": "Email Template",
				"name": "Sig Test Raw HTML",
				"subject": "S",
				"use_html": 1,
				"response_html": "<p>Regards:</p>",
			}
		).insert(ignore_permissions=True)
		self.addCleanup(frappe.delete_doc, "Email Template", "Sig Test Raw HTML", force=True)
		signed = self.content_of(self.send(email_template="Sig Test Raw HTML", content="<p>Regards:</p>"))
		self.assertEqual(self.count(signed), 1)

	def test_account_mode_and_none_mode(self):
		self.assertIn("Sales team", self.content_of(self.send(mode="account")))
		unsigned = self.content_of(self.send(mode="none"))
		self.assertEqual(self.count(unsigned), 0)
		self.assertNotIn("Kind regards", unsigned)

	def test_without_a_signature_mode_nothing_is_added(self):
		self.assertEqual(self.count(self.content_of(self.send(mode=None))), 0)

	def test_the_selected_account_is_respected(self):
		self.set_own_signature(None)
		self.assertIn("Sales team", self.content_of(self.send(sender=self.account_address)))
		self.assertEqual(self.count(self.content_of(self.send(sender=self.other_address))), 0)

	def test_a_resent_draft_with_its_old_signature_gets_no_second_one(self):
		first = self.send()
		again = self.send(content=self.content_of(first))
		self.assertEqual(self.count(self.content_of(again)), 1)

	def test_a_provider_with_an_opinion_signs_on_its_own_so_the_fork_adds_nothing(self):
		with hooks_with(PROVIDER):
			communication = self.send()
		self.assertEqual(self.count(self.content_of(communication)), 0)
		self.assertTrue(provider_with_opinion.calls)

	def test_the_account_chosen_by_another_app_before_insert_is_the_one_signed_for(self):
		self.set_own_signature(None)

		def route(doc, method=None):
			# what another app's `before_insert` does: it picks the mailbox the email goes out from
			doc.sender, doc.email_account = self.account_address, ACCOUNT

		from crm.overrides import communication

		with patch.object(communication, "thread_to_threadable", route):
			communication_name = self.send(sender=self.other_address)
		self.assertIn("Sales team", self.content_of(communication_name))

	def test_an_automated_mail_is_not_signed_by_the_fork(self):
		frappe.flags.email_signature_context = "automated"
		self.assertEqual(self.count(self.content_of(self.send())), 0)

	def test_automation_action_marks_its_mail_automated_and_restores_the_flag(self):
		frappe.flags.email_signature_context = "manual"
		seen = []

		def fake_make(**kwargs):
			seen.append((frappe.flags.email_signature_context, kwargs.get("email_template")))
			return {"name": "x"}

		with patch("frappe.core.doctype.communication.email.make", fake_make):
			SendEmailToRecord().execute(self.lead, {"subject": "Hi", "message": "<p>Yo</p>"}, {})
		self.assertEqual(seen, [("automated", None)])
		self.assertEqual(frappe.flags.email_signature_context, "manual")

	def test_a_failing_signature_step_does_not_stop_the_mail(self):
		with patch.object(signature, "core_like_fallback", side_effect=RuntimeError("boom")):
			communication = self.send()
		self.assertEqual(self.count(self.content_of(communication)), 0)
		self.assertTrue(frappe.db.exists("Email Queue", {"communication": communication}))

	def test_removed_signature_fields_do_not_break_the_mail(self):
		original = frappe.db.get_value

		def get_value(doctype, filters=None, *args, **kwargs):
			if doctype == "Email Account" and isinstance(filters, dict) and "add_signature" in filters:
				raise frappe.db.OperationalError("Unknown column 'add_signature'")
			return original(doctype, filters, *args, **kwargs)

		with patch("frappe.db.get_value", get_value):
			communication = self.send()
			result = core_like_fallback(sender=self.account_address, mode="account")
		self.assertTrue(frappe.db.exists("Email Queue", {"communication": communication}))
		self.assertEqual(self.count(self.content_of(communication)), 1)  # the own signature still goes out
		self.assertEqual(result["source"], "none")

	def test_sign_communication_ignores_received_and_non_email_communications(self):
		frappe.form_dict["signature_mode"] = "default"
		received = frappe.get_doc(
			{
				"doctype": "Communication",
				"sent_or_received": "Received",
				"communication_medium": "Email",
				"communication_type": "Communication",
				"content": "<p>Hi</p>",
			}
		)
		sign_communication(received)
		self.assertEqual(received.content, "<p>Hi</p>")

	def test_preview_endpoint(self):
		result = get_signature_preview("CRM Lead", self.lead.name, sender=self.account_address)
		self.assertEqual(set(result), {"html", "source", "label", "warning", "show_preview"})
		self.assertEqual(result["source"], "user")
		self.assertEqual(get_signature_preview("CRM Lead", self.lead.name, mode="none")["html"], "")

	def test_preview_is_sanitized(self):
		self.set_own_signature("<p>Hi</p><script>alert(1)</script>")
		self.assertNotIn("<script", get_signature_preview("CRM Lead", self.lead.name)["html"])

	def test_preview_is_sanitized_even_when_the_signature_is_a_json_string(self):
		# sanitize_html() returns a JSON-valid string untouched unless always_sanitize is set
		self.set_own_signature('"<img src=x onerror=alert(1)>"')
		html = get_signature_preview("CRM Lead", self.lead.name)["html"]
		self.assertNotIn("onerror", html)

	def test_preview_passes_the_choice_to_a_provider_and_respects_show_preview(self):
		with hooks_with(PROVIDER):
			result = get_signature_preview(
				"CRM Lead", self.lead.name, email_template="T", mode="account", sender=self.account_address
			)
		self.assertFalse(result["show_preview"])
		call = provider_with_opinion.calls[-1]
		self.assertEqual((call["email_template"], call["mode"], call["context"]), ("T", "account", "manual"))

	def test_preview_survives_a_failing_resolver(self):
		with patch.object(signature, "resolve_signature", side_effect=RuntimeError("boom")):
			result = get_signature_preview("CRM Lead", self.lead.name)
		self.assertEqual(result["source"], "none")

	def test_preview_needs_read_permission(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.PermissionError):
			get_signature_preview("CRM Lead", self.lead.name)
