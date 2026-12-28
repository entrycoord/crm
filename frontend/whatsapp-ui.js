import fs from 'fs'
import path from 'path'

// The whatsapp app is optional on a site. With it beside CRM its UI is built in; without
// it the build takes the empty stand-in of whatsapp-stub/, so a build never downloads
// code (upstream clones a release of the app instead).
const sibling = path.resolve(import.meta.dirname, '../../whatsapp/ui/src')
const standIn = path.resolve(import.meta.dirname, 'whatsapp-stub/ui/src')

export function whatsappUISource() {
  return fs.existsSync(sibling) ? sibling : standIn
}
