import { describe, expect, it } from 'vitest'
import {
  cardLines,
  humanizeId,
  outlineItems,
  summaryFor,
  triggerLines,
  valueText,
} from '../../src/components/Settings/WorkflowAutomations/workflowSummaries'
import {
  durationText,
  newStep,
  toTree,
} from '../../src/components/Settings/WorkflowAutomations/workflowSteps'
import { FOLLOW_UP_FLOW } from '../helpers/followUpFlow'

const FIELDS = {
  'CRM Lead': [
    { fieldname: 'status', label: 'Állapot' },
    { fieldname: 'followup_mail_on', label: 'Follow-up mail sent' },
    { fieldname: 'offer_category', label: 'Offer category' },
    { fieldname: 'email', label: 'E-mail' },
    { fieldname: 'brand', label: 'Brand' },
  ],
}

const SCHEMAS = {
  SetFieldValue: { label: 'Mező értékének beállítása' },
  SendCRMEmail: { label: 'E-mail az érdeklődőnek' },
  CreateDocument: { label: 'Dokumentum létrehozása' },
  SetLeadTemperature: {
    label: 'Hőmérséklet beállítása',
    params_schema: [{ fieldname: 'temperature', label: 'Hőmérséklet' }],
  },
}

function context(overrides = {}) {
  return {
    actionSchema: (type) => SCHEMAS[type] || null,
    targetDoctype: () => 'CRM Lead',
    fieldLabel: (doctype, name) =>
      (FIELDS[doctype] || []).find((field) => field.fieldname === name)
        ?.label || null,
    hasFields: (doctype) => Boolean(FIELDS[doctype]),
    eventLabel: (name) => `event:${name}`,
    relationshipLabel: (doctype, name) => `rel:${name}`,
    ...overrides,
  }
}

const action = (action_type, params = {}, extra = {}) =>
  newStep({ action_type, params: JSON.stringify(params), ...extra })

describe('summaryFor: one sentence per action type', () => {
  it('Set Field Value lists each field with its label and value', () => {
    const summary = summaryFor(
      action('SetFieldValue', {
        values: { status: 'Quoted', brand: 'ACME' },
      }),
      context(),
    )

    expect(summary.title).toBe('Mező értékének beállítása')
    expect(summary.lines).toEqual(['Állapot = Quoted', 'Brand = ACME'])
    expect(summary.notice).toBe('')
  })

  it('reads the single field/value shape too, and an empty value as such', () => {
    const summary = summaryFor(
      action('SetFieldValue', { field: 'followup_mail_on', value: '' }),
      context(),
    )

    expect(summary.lines).toEqual(['Follow-up mail sent = (empty)'])
  })

  it('shows a template as words, never as code', () => {
    const now = summaryFor(
      action('SetFieldValue', {
        values: { followup_mail_on: '{{ frappe.utils.now() }}' },
      }),
      context(),
    )
    const mixed = summaryFor(
      action('CreateDocument', {
        doctype: 'CRM Task',
        values: { title: 'Hívd fel: {{ doc.lead_name or doc.name }}' },
      }),
      context(),
    )

    expect(now.lines).toEqual(['Follow-up mail sent = the current time'])
    expect(mixed.lines).toEqual(['CRM Task', 'Hívd fel: …'])
    expect(JSON.stringify([now, mixed])).not.toMatch(/\{\{|frappe\.utils/)
  })

  it('folds more than two field writes into a count', () => {
    const summary = summaryFor(
      action('SetFieldValue', { values: { a: 1, b: 2, c: 3, d: 4 } }),
      context({ hasFields: () => false }),
    )

    expect(summary.lines).toEqual(['a = 1', 'b = 2', '+2 more'])
  })

  it('Email the record names the template and the recipient', () => {
    const summary = summaryFor(
      action('SendCRMEmail', { email_template: 'Basic follow-up' }),
      context(),
    )

    expect(summary.title).toBe('E-mail az érdeklődőnek')
    expect(summary.lines).toEqual([
      'Template: Basic follow-up',
      "To: the record's email address",
    ])
  })

  it('Email without a template falls back to the subject', () => {
    const summary = summaryFor(
      action('SendCRMEmail', { subject: 'Ajánlat', sender: 'a@b.hu' }),
      context(),
    )

    expect(summary.lines).toEqual([
      'Subject: Ajánlat',
      "To: the record's email address",
      'Send as: a@b.hu',
    ])
  })

  it.each([
    [
      'IncrementFieldValue',
      { field: 'brand', amount: 2 },
      ['Increase Brand by 2'],
    ],
    [
      'SendNotification',
      { recipients: ['a@b.hu', 'c@d.hu'], subject: 'Hello' },
      ['To: a@b.hu, c@d.hu', 'Subject: Hello'],
    ],
    ['AssignToUser', { assign_to: '["a@b.hu"]' }, ['To: a@b.hu']],
    [
      'CallWebhook',
      { method: 'POST', url: 'https://example.com/hook?x=1' },
      ['POST example.com'],
    ],
    [
      'RunScript',
      { server_script: 'Notify boss' },
      ['Server Script: Notify boss'],
    ],
    ['RunScript', { script: 'print(1)' }, ['Inline script']],
    [
      'AdjustLeadScore',
      { amount: 5, reason: 'Replied' },
      ['+5', 'Reason: Replied'],
    ],
    ['AdjustLeadScore', { amount: -3 }, ['-3']],
    [
      'ConvertLeadToDeal',
      { if_converted: 'Return Existing' },
      ['If already converted: Return Existing'],
    ],
    [
      'SendCRMNotification',
      { notification_text: 'Look', recipients: ['a@b.hu'] },
      ['Look', 'To: a@b.hu'],
    ],
  ])('%s reads in plain words', (type, params, lines) => {
    expect(summaryFor(action(type, params), context()).lines).toEqual(lines)
  })

  it('Set Lead Temperature uses the parameter label and the translated option', () => {
    const summary = summaryFor(
      action('SetLeadTemperature', { temperature: 'Warm' }),
      context(),
    )

    expect(summary.lines).toEqual(['Hőmérséklet: Warm'])
  })

  it('Create Document shows the document type and what it is called', () => {
    const summary = summaryFor(
      action('CreateDocument', {
        doctype: 'CRM Task',
        values: { title: 'Call back', priority: 'High' },
      }),
      context(),
    )

    expect(summary.lines).toEqual(['CRM Task', 'Call back'])
  })
})

describe('summaryFor: any other action reads from its schema', () => {
  const schema = {
    label: 'Egyedi művelet',
    params_schema: [
      { fieldname: 'alpha', label: 'Alfa', fieldtype: 'Data' },
      { fieldname: 'beta', label: 'Béta', fieldtype: 'Data', summary: 1 },
      { fieldname: 'gamma', label: 'Gamma', fieldtype: 'Data' },
      { fieldname: 'body', label: 'Törzs', fieldtype: 'Text Editor' },
      { fieldname: 'flag', label: 'Jelző', fieldtype: 'Check' },
    ],
  }
  const own = () =>
    context({ actionSchema: (type) => (type === 'Own' ? schema : null) })

  it('shows the params the action flags with `summary`', () => {
    const step = action('Own', { alpha: 'a', beta: 'b', gamma: 'c' })

    expect(summaryFor(step, own()).lines).toEqual(['Béta: b'])
  })

  it('without flags shows the first two simple params that have a value', () => {
    const noFlags = {
      ...schema,
      params_schema: schema.params_schema.map((param) => ({
        ...param,
        summary: undefined,
      })),
    }
    const step = action('Own', { alpha: 'a', gamma: 'c', beta: 'b' })

    expect(
      summaryFor(step, context({ actionSchema: () => noFlags })).lines,
    ).toEqual(['Alfa: a', 'Béta: b'])
  })

  it('shows a Check param as Yes or No and skips rich text', () => {
    const only = {
      label: 'X',
      params_schema: schema.params_schema.filter((p) =>
        ['flag', 'body'].includes(p.fieldname),
      ),
    }
    const step = action('Own', { flag: 1, body: '<p>Hi</p>' })

    expect(
      summaryFor(step, context({ actionSchema: () => only })).lines,
    ).toEqual(['Jelző: Yes'])
  })

  it('reads a Select that names a field as that field label', () => {
    const dated = {
      label: 'Dátum',
      params_schema: [
        { fieldname: 'target_field', label: 'Cél', fieldtype: 'Select' },
        {
          fieldname: 'on_problem',
          label: 'Hiba esetén',
          fieldtype: 'Select',
          options: 'Fail step\nSkip and notify',
        },
      ],
    }
    const step = action('Dated', {
      target_field: 'followup_mail_on',
      on_problem: 'Fail step',
    })

    expect(
      summaryFor(step, context({ actionSchema: () => dated })).lines,
    ).toEqual(['Cél: Follow-up mail sent', 'Hiba esetén: Fail step'])
  })
})

describe('summaryFor: conditions', () => {
  const condition = (step_condition, extra = {}) =>
    newStep({ step_type: 'If', step_condition, ...extra })

  it('reads a simple condition with the field label', () => {
    const summary = summaryFor(
      condition('doc.offer_category == "BASIC"'),
      context(),
    )

    expect(summary.title).toBe('Offer category is BASIC')
  })

  it('never puts Python on the card: custom expressions are named, the text stays in `full`', () => {
    const expression =
      'context["event"].get("outcome") == "Timed Out" and not doc.get("followup_off")'
    const summary = summaryFor(condition(expression), context())

    expect(summary.title).toBe('Custom (Python) condition')
    expect(summary.lines.join(' ')).not.toContain('context')
    expect(summary.title).not.toContain('doc.')
    expect(summary.full).toContain(expression)
  })

  it('describes the related-records half as a sentence', () => {
    const related = JSON.stringify({
      type: 'RelatedNotExists',
      source: 'trigger',
      relationship: 'communications',
      filters: [['sent_or_received', '=', 'Received']],
    })
    const summary = summaryFor(
      condition('doc.status == "Quoted"', { related_condition: related }),
      context(),
    )

    expect(summary.title).toBe('Állapot is Quoted')
    expect(summary.lines).toEqual(['No matching related rel:communications'])
  })

  it('does not choke on a related condition that is not JSON', () => {
    const summary = summaryFor(
      condition('doc.status == "x"', { related_condition: 'not json' }),
      context(),
    )

    expect(summary.lines).toEqual(['Related-records condition'])
  })

  it('asks for a condition when there is none', () => {
    expect(summaryFor(condition(''), context()).title).toBe('Set a condition')
  })
})

describe('summaryFor: waits', () => {
  it('Wait names the time', () => {
    const wait = newStep({
      step_type: 'Wait',
      params: '{"value": 2, "unit": "Days"}',
    })

    expect(summaryFor(wait, context()).title).toBe('Wait 2 days')
  })

  it('Wait for event names the event and when it gives up', () => {
    const wait = newStep({
      step_type: 'WaitForEvent',
      params: JSON.stringify({
        event_name: 'crm.prospect_message_received',
        timeout_value: 4,
        timeout_unit: 'Days',
      }),
    })
    const summary = summaryFor(wait, context())

    expect(summary.title).toBe('event:crm.prospect_message_received')
    expect(summary.lines).toEqual(['Waits at most 4 days'])
  })
})

describe('summaryFor: fault tolerance (D27)', () => {
  it('a field that no longer exists keeps its name and raises a notice', () => {
    const summary = summaryFor(
      action('SetFieldValue', { values: { removed_field: 'x' } }),
      context(),
    )

    expect(summary.lines).toEqual(['removed_field = x'])
    expect(summary.notice).toBe('Field removed_field no longer exists')
  })

  it('standard record fields are never reported as missing', () => {
    const summary = summaryFor(
      action('SetFieldValue', { values: { owner: 'a@b.hu' } }),
      context(),
    )

    expect(summary.notice).toBe('')
  })

  it('no field list loaded yet: no verdict, no notice', () => {
    const summary = summaryFor(
      action('SetFieldValue', { values: { removed_field: 'x' } }),
      context({ hasFields: () => false }),
    )

    expect(summary.notice).toBe('')
  })

  it('a missing action definition reads as words and warns, never the raw id', () => {
    const summary = summaryFor(
      action('SendCRMEmail', { email_template: 'T' }),
      context({ actionSchema: () => null }),
    )

    expect(summary.title).toBe('Send CRM Email')
    expect(summary.notice).toBe(
      'The definition of this action is not available',
    )
    expect(summary.title).not.toBe('SendCRMEmail')
  })

  it('broken params JSON still gives a titled card', () => {
    const summary = summaryFor(
      newStep({ action_type: 'SetFieldValue', params: '{not json' }),
      context(),
    )

    expect(summary.title).toBe('Mező értékének beállítása')
    expect(summary.lines).toEqual([])
  })

  it('a registry that throws everywhere never throws out of summaryFor', () => {
    const explosive = new Proxy(
      {},
      {
        get() {
          return () => {
            throw new Error('boom')
          }
        },
      },
    )

    expect(() =>
      summaryFor(action('SetFieldValue', { field: 'x', value: 1 }), explosive),
    ).not.toThrow()
    const summary = summaryFor(action('SetFieldValue'), explosive)
    expect(summary.title).toBeTruthy()
  })

  it('junk input still returns a card model', () => {
    for (const junk of [null, undefined, {}, { step_type: 'Nope' }, 5]) {
      const summary = summaryFor(junk, context())
      expect(typeof summary.title).toBe('string')
      expect(summary.title).not.toBe('')
      expect(Array.isArray(summary.lines)).toBe(true)
    }
  })

  it('no unknown action type is an empty card', () => {
    expect(summaryFor(newStep(), context()).title).toBe('Configure action')
  })

  it('a bad `summary` entry in a schema does not break the generic reader', () => {
    const weird = { label: 'W', params_schema: [null, 7, { fieldname: 'x' }] }
    expect(() =>
      summaryFor(action('W', { x: 1 }), context({ actionSchema: () => weird })),
    ).not.toThrow()
  })
})

describe('valueText', () => {
  it.each([
    [undefined, '(empty)'],
    ['', '(empty)'],
    ['Quoted', 'Quoted'],
    ['{{ frappe.utils.now() }}', 'the current time'],
    ['{{ frappe.utils.nowdate() }}', 'the current date'],
    ['{{ doc.name }}', 'a calculated value'],
    ['Szia {{ doc.first_name }}!', 'Szia …!'],
    ['<p>Hello <b>you</b></p>', 'Hello you'],
    [[1, 'a'], '1, a'],
    [{ a: 1, b: 2 }, '2 entries'],
  ])('%j -> %s', (value, text) => {
    expect(valueText(value)).toBe(text)
  })

  it('shows a Check value as Yes or No', () => {
    expect(valueText(1, 'Check')).toBe('Yes')
    expect(valueText('0', 'Check')).toBe('No')
  })

  it('cuts a long value', () => {
    const text = valueText('x'.repeat(300))
    expect(text.length).toBeLessThanOrEqual(80)
    expect(text.endsWith('…')).toBe(true)
  })
})

describe('helpers', () => {
  it('durationText reads a time span as a phrase', () => {
    expect(durationText(1, 'Days')).toBe('1 day')
    expect(durationText('4', 'Days')).toBe('4 days')
    expect(durationText(2, 'Hours')).toBe('2 hours')
    expect(durationText(1, 'Minutes')).toBe('1 minute')
    expect(durationText(30, 'Seconds')).toBe('30 seconds')
    expect(durationText(3, 'Fortnights')).toBe('3 Fortnights')
  })

  it('humanizeId splits camel case and acronyms', () => {
    expect(humanizeId('SendCRMEmail')).toBe('Send CRM Email')
    expect(humanizeId('SetFieldValue')).toBe('Set Field Value')
    expect(humanizeId('crm.deal_won')).toBe('crm deal won')
    expect(humanizeId('')).toBe('')
  })

  it('cardLines keeps three lines and counts the rest', () => {
    expect(cardLines(['a', 'b', 'c'])).toEqual(['a', 'b', 'c'])
    expect(cardLines(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', '+3 more'])
  })
})

describe('triggerLines', () => {
  it('names the field change and the flow filters', () => {
    const lines = triggerLines(
      {
        trigger_type: 'Field Value Changed',
        document_type: 'CRM Lead',
        trigger_field: 'status',
        to_value: 'Quoted',
        filters: '[["email", "is", "set"], ["brand", "is", "set"]]',
      },
      context(),
    )

    expect(lines).toEqual([
      'on CRM Lead',
      'Állapot changes to Quoted',
      'Only when: E-mail is set and Brand is set',
    ])
  })

  it('names a Python flow condition instead of showing it', () => {
    const lines = triggerLines(
      {
        trigger_type: 'Doc Created',
        document_type: 'CRM Lead',
        condition: 'doc.email and doc.get("x")',
      },
      context(),
    )

    expect(lines.at(-1)).toBe('Only when: Custom (Python) condition')
  })

  it('is empty without a trigger and survives bad filters', () => {
    expect(triggerLines({}, context())).toEqual([])
    expect(
      triggerLines(
        { trigger_type: 'Doc Created', document_type: 'X', filters: '{bad' },
        context(),
      ),
    ).toEqual(['on X'])
  })
})

describe('outlineItems on the 10-step follow-up flow', () => {
  const items = outlineItems(toTree(FOLLOW_UP_FLOW), context())

  it('numbers every step, nested ones under their parent', () => {
    const numbers = []
    const walk = (list) =>
      list.forEach((item) => {
        numbers.push(item.number)
        item.arms.forEach((arm) => walk(arm.items))
      })
    walk(items)

    expect(numbers).toEqual([
      '1',
      '2',
      '3',
      '3.1',
      '3.1.1',
      '3.1.2',
      '3.2',
      '4',
      '5',
      '5.1',
    ])
  })

  it('gives every step a title and never raw Python or JSON', () => {
    const texts = []
    const walk = (list) =>
      list.forEach((item) => {
        texts.push(item.title, ...item.lines)
        expect(item.title).not.toBe('')
        item.arms.forEach((arm) => walk(arm.items))
      })
    walk(items)

    const text = texts.join('\n')
    expect(text).not.toMatch(/context\[|doc\.get|\{\{|\{"/)
    expect(text).toContain('Follow-up mail sent = (empty)')
    expect(text).toContain('Follow-up mail sent = the current time')
  })

  it('keeps the author key on each item and omits empty arms', () => {
    expect(items[1].stepKey).toBe('wait_4_days')
    expect(items[1].arms).toEqual([])
    expect(items[2].arms.map((arm) => arm.name)).toEqual(['If'])
  })
})
