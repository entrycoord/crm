// Stand-in for `@whatsapp/ui` in a build without the whatsapp app beside CRM (whatsapp-ui.js).
// CRM shows its WhatsApp screens only where that app is installed, so nothing here is ever
// seen; it only has to satisfy the imports. To use WhatsApp, put the app beside CRM and
// build again: its real UI is then built in.
import { reactive } from 'vue'

const nothing = () => null

export const WhatsAppSettings = nothing
export const TemplateContent = nothing
export const AccountChooser = nothing
export const MessageInput = nothing
export const MessageList = nothing

export function useMessages() {
  return reactive({
    messages: [],
    loading: false,
    error: null,
    needsAccount: false,
    account: null,
    chosenAccount: null,
    accounts: [],
    defaultAccount: null,
    canSetDefault: false,
    reload: nothing,
    react: nothing,
    setReplyTo: nothing,
    chooseAccount: nothing,
    clearAccount: nothing,
    setDefaultAccount: nothing,
  })
}

export function useTemplates() {
  return reactive({ templates: [], error: null, sendTemplate: nothing })
}
