import frappeUIPreset, { content as frappeUIContent } from 'frappe-ui/tailwind'

export default {
  presets: [frappeUIPreset],
  content: [
    './index.html',
    './src/**/*.{vue,js,ts,jsx,tsx}',
    ...frappeUIContent,
    // @whatsapp/ui source, beside CRM or the pinned release whatsapp-ui.js clones — its icons
    // are `lucide-*` utility classes, and unscanned source fails silently as blank icons
    '../../whatsapp/ui/src/**/*.{vue,js,ts,jsx,tsx}',
    './.cache/whatsapp/*/ui/src/**/*.{vue,js,ts,jsx,tsx}',
    // linked @framework/ui source (apps/frappe/ui/src) — scan so its utility and
    // arbitrary-variant classes (e.g. Notifications TabButtons overrides) are generated
    '../../frappe/ui/src/**/*.{vue,js,ts,jsx,tsx}',
  ],
  safelist: [
    '!text-ink-gray-7',
    '!text-ink-blue-6',
    '!text-ink-green-7',
    '!text-ink-red-6',
    '!text-ink-pink-6',
    '!text-ink-orange-6',
    '!text-ink-amber-6',
    '!text-ink-yellow-6',
    '!text-ink-cyan-6',
    '!text-ink-teal-6',
    '!text-ink-violet-6',
    '!text-ink-purple-6',
    '!text-ink-gray-9',
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}
