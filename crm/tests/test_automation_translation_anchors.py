"""The Automation Flow editor translates registry text (action, parameter, event and
relationship labels) in the browser, so every such text needs a literal anchor the
translation extractor can read: `crm/automation/translation_anchors.py` for what the CRM
registers, `frontend/src/translationAnchors.js` for the framework's own registry.

A new action, parameter, event or relationship added without an anchor fails here."""

import ast
import json
import re
from pathlib import Path

import frappe

import crm.hooks as crm_hooks
from crm.automation.relationships import DEFINITIONS
from crm.tests import CRMTestCase

CRM_ROOT = Path(__file__).resolve().parents[2]
PY_ANCHORS = CRM_ROOT / "crm" / "automation" / "translation_anchors.py"
JS_ANCHORS = CRM_ROOT / "frontend" / "src" / "translationAnchors.js"

# Protocol and product tokens that read the same in every language.
NOT_TRANSLATED = {"GET", "POST", "PUT", "PATCH", "DELETE", "URL"}

JS_LITERAL = re.compile(r'__\(\s*"((?:[^"\\]|\\.)*)"\s*\)')
EDITOR_DOCTYPES = ("CRM Lead", "CRM Deal")


def py_anchors() -> set[str]:
	tree = ast.parse(PY_ANCHORS.read_text(encoding="utf-8"))
	found = set()
	for node in ast.walk(tree):
		if (
			isinstance(node, ast.Call)
			and isinstance(node.func, ast.Name)
			and node.func.id == "_"
			and node.args
			and isinstance(node.args[0], ast.Constant)
			and isinstance(node.args[0].value, str)
		):
			found.add(node.args[0].value)
	return found


def js_anchors() -> set[str]:
	return {json.loads(f'"{raw}"') for raw in JS_LITERAL.findall(JS_ANCHORS.read_text(encoding="utf-8"))}


def action_texts(action) -> set[str]:
	texts = {action.get("label"), action.get("description")}
	for param in action.get("params_schema") or []:
		texts.update({param.get("label"), param.get("description")})
		if param.get("fieldtype") == "Select":
			texts.update((param.get("options") or "").split("\n"))
	return {text for text in texts if text}


def event_texts(event) -> set[str]:
	texts = {event.get("label"), event.get("description")}
	texts.update(option.get("label") for option in event.get("correlation_options") or [])
	return {text for text in texts if text}


class TestAutomationTranslationAnchors(CRMTestCase):
	"""The texts are collected once in `setUpClass`, so a failing test prints only what is missing."""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		cls.anchors = py_anchors() | js_anchors()
		cls.action_texts = set()
		cls.event_texts = set()
		for doctype in EDITOR_DOCTYPES:
			capabilities = frappe.get_attr("frappe.automation_engine.api.get_automation_capabilities")(
				doctype
			)
			for action in capabilities["actions"]:
				if action["app"] in ("crm", "frappe"):
					cls.action_texts |= action_texts(action)
			for event in capabilities["custom_events"] + capabilities["trigger_events"]:
				if event["value"].startswith("crm."):
					cls.event_texts |= event_texts(event)
		for group in crm_hooks.automation_events:
			for definition in group.values():
				cls.event_texts |= event_texts(definition)
		cls.registered_action_texts = set()
		for path in crm_hooks.automation_actions:
			action = frappe.get_attr(path)
			cls.registered_action_texts |= action_texts(
				{
					"label": action.label,
					"description": action.description,
					"params_schema": action.params_schema,
				}
			)
		cls.relationship_texts = {
			definition["label"]
			for definitions in DEFINITIONS.values()
			for definition in definitions
			if definition.get("label")
		}

	def assert_anchored(self, texts, what):
		missing = sorted(text for text in texts - NOT_TRANSLATED if text not in self.anchors)
		self.assertEqual(
			missing,
			[],
			f"{what}: add these to crm/automation/translation_anchors.py (CRM) or "
			"frontend/src/translationAnchors.js (framework)",
		)

	def test_anchor_files_are_readable_and_not_empty(self):
		self.assertGreater(len(py_anchors()), 20)
		self.assertGreater(len(js_anchors()), 50)

	def test_crm_and_core_actions_are_anchored(self):
		self.assertGreater(len(self.action_texts), 30)
		self.assert_anchored(self.action_texts, "actions")

	def test_crm_events_and_correlations_are_anchored(self):
		self.assertGreater(len(self.event_texts), 8)
		self.assert_anchored(self.event_texts, "events")

	def test_crm_relationship_labels_are_anchored(self):
		self.assertIn("Linked Lead or Deal", self.relationship_texts)
		self.assert_anchored(self.relationship_texts, "relationships")

	def test_every_registered_crm_action_is_anchored_even_if_the_editor_hides_it(self):
		self.assertGreater(len(self.registered_action_texts), 15)
		self.assert_anchored(self.registered_action_texts, "registered CRM actions")

	def test_a_new_action_without_anchor_is_reported(self):
		unanchored = {"Brand new action", "Does something nobody translated"}
		with self.assertRaises(AssertionError):
			self.assert_anchored(unanchored, "demo")
