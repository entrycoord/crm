import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const dir = path.resolve(
  import.meta.dirname,
  '../../src/components/Settings/Telephony',
)
const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8')

// A user without a telephony agent used to open the page through a document fetch that answered
// 404 (plus get_assigned_users / get_doc_permissions errors for the missing document).
describe('Telephony settings page', () => {
  it('asks whether the agent exists with get_value, which answers empty instead of 404', () => {
    const wrapper = read('TelephonySettings.vue')
    expect(wrapper).toContain("url: 'frappe.client.get_value'")
    expect(wrapper).toContain('<TelephonyAgentSettings')
  })

  it('opens the document only when the agent exists; a new agent starts empty with no request', () => {
    const form = read('TelephonyAgentSettings.vue')
    expect(form).toContain("props.agentExists ? getUser().name : ''")
    expect(form).not.toContain('DoesNotExistError')
  })
})
