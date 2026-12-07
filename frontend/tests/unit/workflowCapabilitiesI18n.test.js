import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// the capabilities module reaches frappe-ui's request plugin, which the node test env cannot load
const callMock = vi.hoisted(() => vi.fn())
vi.mock('frappe-ui', () => ({ call: callMock }))

import {
  capabilitiesFor,
  eventLabel,
  loadCapabilities,
  selectChoices,
  translateCapabilities,
  translateLabel,
} from '../../src/components/Settings/WorkflowAutomations/workflowCapabilities'
import {
  unitLabel,
  waitUnitChoices,
} from '../../src/components/Settings/WorkflowAutomations/workflowSteps'

const realUnderscore = globalThis.__
const hu = (text) => `HU(${text})`

function capabilities() {
  return {
    triggers: ['Doc Created'],
    actions: [
      {
        action_type: 'CallWebhook',
        label: 'Call Webhook',
        description: 'Send an HTTP request to an external URL.',
        app: 'frappe',
        app_title: 'Frappe Framework',
        params_schema: [
          { fieldname: 'url', label: 'URL', fieldtype: 'Data' },
          {
            fieldname: 'method',
            label: 'Method',
            fieldtype: 'Select',
            options: 'GET\nPOST',
            description: 'How to call it.',
          },
        ],
      },
    ],
    custom_events: [
      {
        value: 'crm.task_overdue',
        label: 'Task went overdue',
        description: '',
        correlation_options: [
          { label: 'This record', value: '{{ doc.name }}' },
        ],
      },
    ],
    trigger_events: [
      { value: 'crm.deal_lost', label: 'Deal was lost', description: '' },
    ],
    relationships: [{ name: 'tasks', label: 'Tasks', cardinality: 'many' }],
    fields: [
      {
        fieldname: 'email',
        label: 'Primary email',
        fieldtype: 'Data',
        options: 'Email',
      },
    ],
  }
}

beforeEach(() => {
  globalThis.__ = vi.fn((text) => hu(text))
})
afterEach(() => {
  globalThis.__ = realUnderscore
})

describe('translateCapabilities', () => {
  it('runs every displayed registry text through __()', () => {
    const result = translateCapabilities(capabilities())
    const [action] = result.actions
    expect(action.label).toBe(hu('Call Webhook'))
    expect(action.description).toBe(
      hu('Send an HTTP request to an external URL.'),
    )
    expect(action.app_title).toBe(hu('Frappe Framework'))
    expect(action.params_schema.map((p) => p.label)).toEqual([
      hu('URL'),
      hu('Method'),
    ])
    expect(action.params_schema[1].description).toBe(hu('How to call it.'))
    expect(result.custom_events[0].label).toBe(hu('Task went overdue'))
    expect(result.custom_events[0].correlation_options[0].label).toBe(
      hu('This record'),
    )
    expect(result.trigger_events[0].label).toBe(hu('Deal was lost'))
    expect(result.relationships[0].label).toBe(hu('Tasks'))
    expect(result.fields[0].label).toBe(hu('Primary email'))
  })

  it('keeps identifiers, values and option lists exactly as the server sent them', () => {
    const original = capabilities()
    const result = translateCapabilities(original)
    const [action] = result.actions
    expect(action.action_type).toBe('CallWebhook')
    expect(action.app).toBe('frappe')
    expect(action.params_schema[1].fieldname).toBe('method')
    expect(action.params_schema[1].options).toBe('GET\nPOST')
    expect(result.custom_events[0].value).toBe('crm.task_overdue')
    expect(result.custom_events[0].correlation_options[0].value).toBe(
      '{{ doc.name }}',
    )
    expect(result.relationships[0].name).toBe('tasks')
    expect(result.fields[0]).toMatchObject({
      fieldname: 'email',
      options: 'Email',
    })
    expect(result.triggers).toEqual(['Doc Created'])
  })

  it('does not change what it was given', () => {
    const original = capabilities()
    translateCapabilities(original)
    expect(original).toEqual(capabilities())
  })

  it('leaves an untranslated text as it is, never empty', () => {
    globalThis.__ = (text) => text
    const result = translateCapabilities(capabilities())
    expect(result.actions[0].label).toBe('Call Webhook')
    expect(result.fields[0].label).toBe('Primary email')
  })

  it('survives missing sections, empty texts and odd shapes', () => {
    expect(translateCapabilities(null)).toBeNull()
    expect(translateCapabilities({})).toEqual({})
    const odd = translateCapabilities({
      actions: [
        { action_type: 'X', label: '', description: null },
        null,
        'oops',
      ],
      fields: [{ fieldname: 'a' }],
      custom_events: [{ value: 'e', correlation_options: 'none' }],
    })
    expect(odd.actions[0]).toEqual({
      action_type: 'X',
      label: '',
      description: null,
    })
    expect(odd.fields).toEqual([{ fieldname: 'a' }])
    expect(odd.custom_events[0].correlation_options).toBe('none')
  })
})

describe('translated choices keep the stored value', () => {
  it('shows a Select parameter option translated and saves the raw one', () => {
    expect(selectChoices('GET\nPOST\n')).toEqual([
      { label: hu('GET'), value: 'GET' },
      { label: hu('POST'), value: 'POST' },
    ])
    expect(selectChoices(undefined)).toEqual([])
  })

  it('shows the wait units translated', () => {
    expect(waitUnitChoices().map((unit) => unit.value)).toEqual([
      'Seconds',
      'Minutes',
      'Hours',
      'Days',
    ])
    expect(
      waitUnitChoices().every((unit) => unit.label === hu(unit.value)),
    ).toBe(true)
    expect(unitLabel('Days')).toBe(hu('Days'))
    expect(unitLabel('')).toBe('')
  })

  it('leaves a non-text label alone', () => {
    expect(translateLabel(undefined)).toBeUndefined()
    expect(translateLabel('')).toBe('')
  })
})

describe('registry load and event labels', () => {
  it('loads translated capabilities into the cache and finds an event by its name', async () => {
    callMock.mockResolvedValueOnce(capabilities())
    await loadCapabilities('CRM Deal')
    expect(capabilitiesFor('CRM Deal').actions[0].label).toBe(
      hu('Call Webhook'),
    )
    expect(eventLabel('crm.task_overdue')).toBe(hu('Task went overdue'))
    expect(eventLabel('crm.deal_lost')).toBe(hu('Deal was lost'))
  })

  it('makes an unregistered event name readable and translated, never an id', () => {
    expect(eventLabel('crm.some_new_event')).toBe(hu('Some new event'))
    expect(eventLabel('')).toBe('')
  })
})
