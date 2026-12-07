import { beforeAll, describe, expect, it, vi } from 'vitest'

// the capabilities module reaches frappe-ui's request plugin, which the node test env cannot load
const callMock = vi.hoisted(() => vi.fn())
vi.mock('frappe-ui', () => ({ call: callMock }))

import { loadFlowCapabilities } from '../../src/components/Settings/WorkflowAutomations/workflowCapabilities'
import {
  workflowNodes,
  workflowOutline,
} from '../../src/components/Settings/WorkflowAutomations/workflowGraph'
import { toTree } from '../../src/components/Settings/WorkflowAutomations/workflowSteps'
import { FOLLOW_UP_FLOW } from '../helpers/followUpFlow'

const LEAD_FIELDS = [
  { fieldname: 'status', label: 'Állapot', fieldtype: 'Link' },
  {
    fieldname: 'followup_mail_on',
    label: 'Follow-up mail sent',
    fieldtype: 'Datetime',
  },
  { fieldname: 'offer_category', label: 'Offer category', fieldtype: 'Link' },
  { fieldname: 'email', label: 'E-mail', fieldtype: 'Data' },
  { fieldname: 'brand', label: 'Brand', fieldtype: 'Data' },
]

const ACTIONS = [
  { action_type: 'SetFieldValue', label: 'Mező értékének beállítása' },
  { action_type: 'SendCRMEmail', label: 'E-mail az érdeklődőnek' },
  { action_type: 'CreateDocument', label: 'Dokumentum létrehozása' },
]

const EVENTS = [
  { value: 'crm.prospect_message_received', label: 'Az érdeklődő válaszolt' },
]

function capabilities(doctype, fields = LEAD_FIELDS) {
  return {
    triggers: [],
    actions: ACTIONS,
    custom_events: EVENTS,
    trigger_events: EVENTS,
    fields: doctype.startsWith('CRM Lead') ? fields : [],
    relationships: [
      {
        name: 'communications',
        label: 'Kommunikáció',
        target_doctype: 'Communication',
      },
    ],
  }
}

const flowDoc = (overrides = {}) => ({
  document_type: 'CRM Lead',
  trigger_type: 'Field Value Changed',
  trigger_field: 'status',
  to_value: 'Quoted',
  filters: '[["email", "is", "set"], ["brand", "is", "set"]]',
  relationships: null,
  actions: toTree(FOLLOW_UP_FLOW),
  ...overrides,
})

const dataOf = (nodes, key) =>
  nodes.find((node) => node.data.step?.step_key === key).data

describe('flow cards before the registry has loaded', () => {
  it('never show a technical id, and say the definition is missing', () => {
    // a DocType no test loads, so every lookup comes back empty
    const nodes = workflowNodes(flowDoc({ document_type: 'Unloaded Doc' }))
    const send = dataOf(nodes, 'followup_basic')

    expect(send.label).toBe('Send CRM Email')
    expect(send.notice).toBe('The definition of this action is not available')
    nodes.forEach((node) => expect(node.data.label).toBeTruthy())
  })
})

describe('flow cards with the registry loaded (10 steps)', () => {
  let nodes

  beforeAll(async () => {
    callMock.mockImplementation((method, args) =>
      Promise.resolve(capabilities(args.doctype)),
    )
    await loadFlowCapabilities(flowDoc())
    nodes = workflowNodes(flowDoc())
  })

  it('has the trigger and all ten steps', () => {
    expect(nodes).toHaveLength(11)
  })

  it('titles each card in plain words from the registry', () => {
    expect(dataOf(nodes, 'clear_flag').label).toBe('Mező értékének beállítása')
    expect(dataOf(nodes, 'followup_premium').label).toBe(
      'E-mail az érdeklődőnek',
    )
    expect(dataOf(nodes, 'wait_4_days').label).toBe('Az érdeklődő válaszolt')
    expect(dataOf(nodes, 'is_basic').label).toBe('Offer category is BASIC')
  })

  it('writes what each step does on the card', () => {
    expect(dataOf(nodes, 'clear_flag').lines).toEqual([
      'Follow-up mail sent = (empty)',
    ])
    expect(dataOf(nodes, 'flag_followup_sent').lines).toEqual([
      'Follow-up mail sent = the current time',
    ])
    expect(dataOf(nodes, 'wait_4_days').lines).toEqual(['Waits at most 4 days'])
    expect(dataOf(nodes, 'followup_basic').lines).toEqual([
      'Template: Basic follow-up - Did you get to view it?',
      "To: the record's email address",
    ])
    expect(dataOf(nodes, 'still_quoted_no_reply').lines).toEqual([
      'No matching related Kommunikáció',
    ])
  })

  it('keeps Python and JSON off every card, but in the tooltip text', () => {
    nodes.forEach(({ data }) => {
      expect(data.lines.length).toBeLessThanOrEqual(3)
      expect(`${data.label}\n${data.lines.join('\n')}`).not.toMatch(
        /context\[|doc\.|\{\{|\{"|SendCRMEmail|SetFieldValue/,
      )
    })
    const custom = dataOf(nodes, 'still_quoted_no_reply')
    expect(custom.label).toBe('Custom (Python) condition')
    expect(custom.summary).toContain('Timed Out')
  })

  it('shows the author key on the card', () => {
    expect(dataOf(nodes, 'call_task').stepKey).toBe('call_task')
  })

  it('describes the trigger with the field change and the filters', () => {
    const trigger = nodes[0].data

    expect(trigger.lines).toEqual([
      'on CRM Lead',
      'Állapot changes to Quoted',
      'Only when: E-mail is set and Brand is set',
    ])
  })

  it('a removed field keeps its name and warns on the card', async () => {
    const without = LEAD_FIELDS.filter(
      (field) => field.fieldname !== 'followup_mail_on',
    )
    callMock.mockImplementation((method, args) =>
      Promise.resolve(capabilities(args.doctype, without)),
    )
    await loadFlowCapabilities(flowDoc({ document_type: 'CRM Lead Reduced' }))
    // the cache is per DocType: a second DocType name carries the reduced field list
    const reduced = workflowNodes(
      flowDoc({ document_type: 'CRM Lead Reduced' }),
    )
    const step = dataOf(reduced, 'clear_flag')

    expect(step.lines).toEqual(['followup_mail_on = (empty)'])
    expect(step.notice).toBe('Field followup_mail_on no longer exists')
  })
})

describe('a registry that cannot be loaded', () => {
  it('rejects, so the page can warn once, and the cards stay readable', async () => {
    callMock.mockRejectedValue(new Error('offline'))

    await expect(
      loadFlowCapabilities(flowDoc({ document_type: 'Offline Doc' })),
    ).rejects.toThrow('offline')
    const nodes = workflowNodes(flowDoc({ document_type: 'Offline Doc' }))
    expect(nodes).toHaveLength(11)
    nodes.forEach(({ data }) => expect(data.label).toBeTruthy())
  })
})

describe('overview of the same flow', () => {
  it('lists the trigger lines in full and all ten steps', () => {
    const { trigger, items } = workflowOutline(flowDoc())
    const count = (list) =>
      list.reduce(
        (total, item) =>
          total + 1 + item.arms.reduce((sum, arm) => sum + count(arm.items), 0),
        0,
      )

    expect(trigger.lines.length).toBeGreaterThanOrEqual(3)
    expect(count(items)).toBe(10)
  })

  it('survives a flow with no steps and no trigger', () => {
    const { trigger, items } = workflowOutline({
      document_type: 'CRM Lead',
      actions: [],
    })

    expect(items).toEqual([])
    expect(trigger.lines).toEqual([])
  })
})
