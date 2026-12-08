"""Isolated checks (stdlib unittest, no bench): the crm_head_stylesheets and crm_head_scripts hook collectors."""

import importlib.util
import re
import sys
import types
import unittest
from pathlib import Path


def load(attrs: dict):
	"""Load head_stylesheets.py with a stub ``frappe`` whose get_attr resolves from ``attrs``."""
	frappe = types.ModuleType("frappe")
	frappe.logged = []

	def get_attr(path):
		value = attrs[path]
		if isinstance(value, Exception):
			raise value
		return value

	frappe.get_attr = get_attr
	frappe.log_error = lambda *a, **k: frappe.logged.append(k.get("title") or (a[0] if a else None))
	path = Path(__file__).resolve().parents[1] / "utils" / "head_stylesheets.py"
	saved = sys.modules.get("frappe")
	sys.modules["frappe"] = frappe
	try:
		spec = importlib.util.spec_from_file_location("head_stylesheets_under_test", path)
		module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(module)
	finally:
		if saved is None:
			sys.modules.pop("frappe", None)
		else:
			sys.modules["frappe"] = saved
	return module, frappe


class CollectHeadStylesheetsTest(unittest.TestCase):
	def test_empty_hooks_give_empty_list(self):
		module, frappe = load({})
		self.assertEqual(module.collect_head_stylesheets([]), [])
		self.assertEqual(module.collect_head_stylesheets(None), [])
		self.assertEqual(frappe.logged, [])

	def test_hrefs_are_collected_in_hook_order(self):
		module, _ = load({"a.one": lambda: ["/a.css", "/b.css"], "b.two": lambda: ["https://cdn.example/c.css"]})
		self.assertEqual(
			module.collect_head_stylesheets(["a.one", "b.two"]),
			["/a.css", "/b.css", "https://cdn.example/c.css"],
		)

	def test_duplicates_are_dropped(self):
		module, _ = load({"a": lambda: ["/a.css", "/a.css"], "b": lambda: ["/b.css", "/a.css"]})
		self.assertEqual(module.collect_head_stylesheets(["a", "b"]), ["/a.css", "/b.css"])

	def test_empty_result_is_fine(self):
		module, frappe = load({"a": lambda: []})
		self.assertEqual(module.collect_head_stylesheets(["a"]), [])
		self.assertEqual(frappe.logged, [])

	def test_only_local_paths_and_https_are_kept(self):
		module, _ = load(
			{
				"a": lambda: [
					"/api/method/x.stylesheet?app=crm&v=abc123",
					"http://insecure.example/a.css",
					"//cdn.example/a.css",
					"/\\evil.example/a.css",
					"javascript:alert(1)",
					"data:text/css,body{}",
					"relative.css",
					"",
					None,
					42,
				]
			}
		)
		self.assertEqual(module.collect_head_stylesheets(["a"]), ["/api/method/x.stylesheet?app=crm&v=abc123"])

	def test_hrefs_that_could_break_out_of_the_attribute_are_dropped(self):
		module, _ = load(
			{"a": lambda: ['/a.css" onload="x', "/a.css'x", "/a.css<x", "/a css", "/a.css\n", "/ok.css"]}
		)
		self.assertEqual(module.collect_head_stylesheets(["a"]), ["/ok.css"])

	def test_raising_hook_is_logged_and_skipped(self):
		def boom():
			raise RuntimeError("broken")

		module, frappe = load({"bad": boom, "good": lambda: ["/ok.css"]})
		self.assertEqual(module.collect_head_stylesheets(["bad", "good"]), ["/ok.css"])
		self.assertEqual(frappe.logged, ["CRM head stylesheet failed: bad"])

	def test_unresolvable_path_is_logged_and_skipped(self):
		module, frappe = load({"good": lambda: ["/ok.css"], "missing": ImportError("no module")})
		self.assertEqual(module.collect_head_stylesheets(["missing", "good"]), ["/ok.css"])
		self.assertEqual(len(frappe.logged), 1)

	def test_non_list_result_is_logged_and_skipped(self):
		module, frappe = load({"bad": lambda: "/a.css", "none": lambda: None, "good": lambda: ["/ok.css"]})
		self.assertEqual(module.collect_head_stylesheets(["bad", "none", "good"]), ["/ok.css"])
		self.assertEqual(len(frappe.logged), 2)

	def test_failing_log_error_does_not_propagate(self):
		module, frappe = load({"bad": RuntimeError("x")})

		def broken_log(*a, **k):
			raise OSError("no log dir")

		frappe.log_error = broken_log
		self.assertEqual(module.collect_head_stylesheets(["bad"]), [])


class CollectHeadScriptsTest(unittest.TestCase):
	def test_empty_hooks_give_empty_list(self):
		module, frappe = load({})
		self.assertEqual(module.collect_head_scripts([]), [])
		self.assertEqual(module.collect_head_scripts(None), [])
		self.assertEqual(frappe.logged, [])

	def test_srcs_are_collected_in_hook_order_without_duplicates(self):
		module, _ = load(
			{
				"a.one": lambda: ["/assets/a/loader.js", "/assets/a/loader.js"],
				"b.two": lambda: ["https://cdn.example/b.js", "/assets/a/loader.js"],
			}
		)
		self.assertEqual(
			module.collect_head_scripts(["a.one", "b.two"]),
			["/assets/a/loader.js", "https://cdn.example/b.js"],
		)

	def test_only_local_paths_and_https_are_kept(self):
		module, _ = load(
			{
				"a": lambda: [
					"/assets/a/loader.js?v=abc123",
					"http://insecure.example/a.js",
					"//cdn.example/a.js",
					"/\\evil.example/a.js",
					"javascript:alert(1)",
					"data:text/javascript,alert(1)",
					"relative.js",
					"",
					None,
					42,
				]
			}
		)
		self.assertEqual(module.collect_head_scripts(["a"]), ["/assets/a/loader.js?v=abc123"])

	def test_srcs_that_could_break_out_of_the_attribute_are_dropped(self):
		module, _ = load(
			{
				"a": lambda: [
					'/a.js" onload="x',
					"/a.js'x",
					"/a.js></script><script>alert(1)",
					"/a js",
					"/a.js\n",
					"/ok.js",
				]
			}
		)
		self.assertEqual(module.collect_head_scripts(["a"]), ["/ok.js"])

	def test_failing_hooks_are_logged_and_skipped(self):
		def boom():
			raise RuntimeError("broken")

		module, frappe = load(
			{
				"bad": boom,
				"missing": ImportError("no module"),
				"not_list": lambda: "/a.js",
				"good": lambda: ["/ok.js"],
			}
		)
		self.assertEqual(module.collect_head_scripts(["bad", "missing", "not_list", "good"]), ["/ok.js"])
		self.assertEqual(
			frappe.logged,
			[
				"CRM head script failed: bad",
				"CRM head script failed: missing",
				"CRM head script failed: not_list",
			],
		)

	def test_failing_log_error_does_not_propagate(self):
		module, frappe = load({"bad": RuntimeError("x")})

		def broken_log(*a, **k):
			raise OSError("no log dir")

		frappe.log_error = broken_log
		self.assertEqual(module.collect_head_scripts(["bad"]), [])

	def test_stylesheet_and_script_hooks_are_kept_apart(self):
		"""The two collectors share the URL rule but log under their own title."""
		module, frappe = load({"bad": RuntimeError("x")})
		module.collect_head_stylesheets(["bad"])
		module.collect_head_scripts(["bad"])
		self.assertEqual(frappe.logged, ["CRM head stylesheet failed: bad", "CRM head script failed: bad"])


def head_template_loop(plugin: str, name: str) -> str:
	"""The Jinja loop a frontend/vite-plugins/<plugin>.js adds to the built crm.html."""
	source = (Path(__file__).resolve().parents[2] / "frontend" / "vite-plugins" / f"{plugin}.js").read_text()
	return re.search(rf"export const {name} = `([^`]*)`", source).group(1)


try:
	import jinja2
except ImportError:  # stdlib-only run outside the bench
	jinja2 = None


@unittest.skipUnless(jinja2, "jinja2 not installed")
class HeadTemplateLoopTest(unittest.TestCase):
	"""What the head loops of the built crm.html render (the template text comes from the vite plugins)."""

	def render(self, **context):
		template = head_template_loop("headStylesheets", "HEAD_STYLESHEETS_JINJA") + head_template_loop(
			"headScripts", "HEAD_SCRIPTS_JINJA"
		)
		return jinja2.Environment().from_string(template).render(**context)

	def test_no_registered_hook_renders_nothing(self):
		"""Without a hook the page is byte-identical to the one before the hooks existed."""
		self.assertEqual(self.render(), "")
		self.assertEqual(self.render(head_stylesheets=[], head_scripts=[]), "")

	def test_scripts_are_deferred_external_and_escaped(self):
		self.assertEqual(
			self.render(head_scripts=["/assets/a/loader.js?x=1&y=2", "https://cdn.example/b.js"]),
			'<script src="/assets/a/loader.js?x=1&amp;y=2" defer></script>'
			'<script src="https://cdn.example/b.js" defer></script>',
		)

	def test_scripts_come_after_stylesheets(self):
		out = self.render(head_stylesheets=["/a.css"], head_scripts=["/a.js"])
		self.assertEqual(out, '<link rel="stylesheet" href="/a.css"><script src="/a.js" defer></script>')


if __name__ == "__main__":
	unittest.main()
