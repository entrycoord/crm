# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import re

import frappe

# a site-local path ("/..." but not protocol-relative "//...") or an https URL,
# without whitespace, quotes or angle brackets so it is safe inside href="..." / src="..."
_HREF = re.compile(r"(?:/(?![/\\])|https://)[^\s\"'<>\\`]+")


def collect_head_stylesheets(hooks: list[str]) -> list[str]:
	"""Collect the stylesheet URLs returned by the ``crm_head_stylesheets`` hook callables.

	Each hook is a dotted path to a ``callable() -> list[str]``. The URLs are rendered
	as ``<link rel="stylesheet">`` after the CRM's own CSS, so they can override it.
	Order is kept, duplicates are dropped. Only site-local paths (``/...``) and
	``https://`` URLs are accepted; anything else is ignored.

	This runs while the CRM page renders, so it must never raise: a hook that fails to
	import, raises or returns something other than a list is logged and skipped.
	"""
	return _collect_head_urls(hooks, "CRM head stylesheet failed")


def collect_head_scripts(hooks: list[str]) -> list[str]:
	"""Collect the script URLs returned by the ``crm_head_scripts`` hook callables.

	Same contract as ``collect_head_stylesheets``: each hook is a dotted path to a
	``callable() -> list[str]``, order is kept, duplicates are dropped, only site-local
	paths (``/...``) and ``https://`` URLs are accepted, and a broken hook is logged and
	skipped. The URLs are rendered as ``<script src="..." defer>`` at the end of
	``<head>``; inline code is not possible.
	"""
	return _collect_head_urls(hooks, "CRM head script failed")


def _collect_head_urls(hooks: list[str], error_title: str) -> list[str]:
	urls: list[str] = []
	for path in hooks or []:
		try:
			result = frappe.get_attr(path)()
			if not isinstance(result, list | tuple):
				raise TypeError(f"{path} returned {type(result).__name__}, expected list")
			for url in result:
				if isinstance(url, str) and _HREF.fullmatch(url) and url not in urls:
					urls.append(url)
		except Exception:
			try:
				frappe.log_error(title=f"{error_title}: {path}")
			except Exception:
				pass  # logging must not break the page load either
	return urls
