"""Regression tests for CRM boot translation delivery."""
import ast
import sys
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

class BootTranslationsTest(unittest.TestCase):
    def boot(self, override, methods, base, lang="hu", hooks=None, user=None, extensions=None, full=False, currencies=()):
        path = Path(__file__).with_name("crm.py")
        tree = ast.parse(path.read_text(encoding="utf-8"))
        module = ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef)], type_ignores=[])
        frappe = SimpleNamespace(
            __version__="test", _dict=dict, local=SimpleNamespace(site="test", lang=lang),
            conf=SimpleNamespace(socketio_port=9000, get=lambda key: None),
            flags=SimpleNamespace(read_only=False), sessions=SimpleNamespace(get_csrf_token=lambda: "token"),
            defaults=SimpleNamespace(get_defaults=dict), get_all=lambda *args, **kwargs: list(currencies), get_roles=lambda: [],
            db=SimpleNamespace(get_default=lambda key: None, get_value=lambda *args: None),
            session=SimpleNamespace(user="test"), get_system_settings=lambda key: 1,
            override_whitelisted_method=lambda method: override or method,
            get_attr=lambda name: methods[name], get_hooks=lambda name: (hooks or []) if name == "crm_boot_translation_layers" else (extensions or []), whitelist=lambda **kwargs: lambda func: func,
        )
        env = dict(frappe=frappe, HAS_AUTOMATION_ENGINE=False, cint=int,
                   get_messages_for_boot=lambda: base, get_translated_doctypes=dict,
                   get_user_translations=lambda code: dict((user or {}).get(code, {})),
                   get_parent_language=lambda code: code.replace("-", "_").split("_")[0] if ("-" in code or "_" in code) else None,
                   get_system_timezone=lambda: "UTC")
        exec(compile(module, str(path), "exec"), env)
        # the real collector has its own unit tests (crm/tests/test_boot_extensions_unit.py)
        env.update(get_state_options=dict, get_default_route=lambda: "/crm", get_title_field_chains=dict,
                   collect_settings_access=dict, converted_leads_shown=lambda: True,
                   collect_settings_pages=lambda paths, roles: {}, collect_record_tabs=lambda paths, roles: {},
                   collect_sidebar_items=lambda paths: [], collect_head_scripts=list,
                   collect_boot_extensions=lambda paths: {k: v for path in paths for k, v in methods[path]().items()})
        # get_boot imports the password check from the framework; there is no framework here
        user_module = SimpleNamespace(needs_password_setup=lambda: False)
        with patch.dict(sys.modules, {"frappe.core.doctype.user.user": user_module}):
            boot = env["get_boot"]()
        return boot if full else boot["translated_messages"]

    def test_boot_hook_preserves_request_locale_and_runtime_messages(self):
        base = {"Accounts": "Site translation", "Runtime": "Custom"}
        def endpoint():
            return {"Accounts": "User language instead of request language"}
        def layer(language):
            self.assertEqual(language, "fr")
            return {"Accounts": "French CRM"}
        result = self.boot("overlay.crm", {"overlay.crm": endpoint, "overlay.boot": layer}, base,
                           lang="fr", hooks=["overlay.boot"])
        self.assertEqual(result, {"Accounts": "French CRM", "Runtime": "Custom"})
        self.assertEqual(base, {"Accounts": "Site translation", "Runtime": "Custom"})

    def test_site_translation_records_win_over_the_crm_layer(self):
        base = {"Accounts": "Site translation", "Other": "Shared"}
        layer = lambda language: {"Accounts": "CRM layer", "Other": "CRM other"}
        user = {"fr": {"Accounts": "Site translation"}}
        result = self.boot(None, {"overlay.boot": layer}, base, lang="fr", hooks=["overlay.boot"], user=user)
        self.assertEqual(result["Accounts"], "Site translation")
        self.assertEqual(result["Other"], "CRM other")
        self.assertEqual(base["Other"], "Shared")

    def test_child_language_site_translation_beats_parent_site_translation(self):
        layer = lambda language: {"A": "layer", "B": "layer"}
        user = {"pt": {"A": "parent", "B": "parent"}, "pt-BR": {"A": "child"}}
        result = self.boot(None, {"overlay.boot": layer}, {}, lang="pt-BR", hooks=["overlay.boot"], user=user)
        self.assertEqual(result, {"A": "child", "B": "parent"})

    def test_boot_extensions_hook_results_land_under_extensions(self):
        ext = lambda: {"report_issue": {"enabled": True, "label": "", "bundle_url": "/assets/x.js"}}
        boot = self.boot(None, {"overlay.ext": ext}, {}, extensions=["overlay.ext"], full=True)
        self.assertEqual(boot["extensions"], {"report_issue": {"enabled": True, "label": "", "bundle_url": "/assets/x.js"}})

    def test_boot_carries_symbol_side_and_format_of_enabled_currencies(self):
        huf = SimpleNamespace(name="HUF", symbol="Ft", symbol_on_right=0, number_format="#.###,##")
        eur = SimpleNamespace(name="EUR", symbol=None, symbol_on_right=1, number_format=None)
        boot = self.boot(None, {}, {}, full=True, currencies=[huf, eur])
        self.assertEqual(boot["currency_formats"], {
            "HUF": {"symbol": "Ft", "symbol_on_right": 0, "number_format": "#.###,##"},
            "EUR": {"symbol": "", "symbol_on_right": 1, "number_format": ""},
        })

    def test_boot_extensions_is_an_empty_dict_without_hooks(self):
        boot = self.boot(None, {}, {}, full=True)
        self.assertEqual(boot["extensions"], {})

    def test_without_override_uses_unchanged_boot_messages(self):
        base = {"Accounts": "Global"}
        result = self.boot(None, {}, base)
        self.assertEqual(result, base)

    def test_real_overlay_is_crm_scoped_without_mutating_cached_base(self):
        import importlib.util
        import os
        overlay = os.environ.get("CRM_TRANSLATIONS_API")
        if not overlay:
            self.skipTest("Set CRM_TRANSLATIONS_API to the optional app's translations_api.py")
        base = {"Accounts": "Global", "Other": "Shared"}
        frappe = SimpleNamespace(session=SimpleNamespace(user="test"),
            db=SimpleNamespace(get_value=lambda *args: "hu", get_single_value=lambda *args: "hu"),
            whitelist=lambda **kwargs: lambda func: func)
        translate = SimpleNamespace(get_all_translations=lambda language: base)
        spec = importlib.util.spec_from_file_location("test_real_translations_api", overlay)
        api = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"frappe": frappe, "frappe.translate": translate}):
            spec.loader.exec_module(api)
            crm_layer = api.get_app_layer("crm", "hu")
            other_keys = set(api.get_app_layer("helpdesk", "hu")) | set(api.get_app_layer("wiki", "hu"))
            key = next(key for key in crm_layer if key not in other_keys)
            base[key] = "Global sentinel"
            result = self.boot("overlay.crm", {"overlay.boot": lambda lang: api.get_app_layer("crm", lang)}, base,
                               hooks=["overlay.boot"])
            self.assertEqual(result[key], crm_layer[key])
            self.assertEqual(api.translations_for("helpdesk")[key], "Global sentinel")
            self.assertEqual(api.translations_for("wiki")[key], "Global sentinel")
            self.assertEqual(base[key], "Global sentinel")

if __name__ == "__main__":
    unittest.main()
