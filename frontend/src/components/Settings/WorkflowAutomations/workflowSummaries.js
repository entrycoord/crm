/**
 * What a flow step says about itself in plain words, for its canvas card and the overview.
 *
 * `summaryFor(step, ctx)` is the one place that turns a stored step (action type, params JSON,
 * condition text) into a translated title and at most a few short lines. It never throws and
 * never returns nothing: a step it cannot describe still gets a title and a warning, so a card
 * is never blank and never shows raw Python or JSON.
 *
 * The registry: an action type may have its own writer in `ACTION_SUMMARIES` (set field,
 * create document, email, ...). Every other action - including those another app registers -
 * falls back to its schema: the params it flags with `summary`, else its first two simple ones.
 *
 * `ctx` supplies what lives outside the step so this file stays free of the editor's stores:
 *   actionSchema(type)            registered action definition, or null while it is not loaded
 *   targetDoctype(step)           DocType the step acts on, or null when unknown
 *   fieldLabel(doctype, name)     translated field label, or null
 *   hasFields(doctype)            whether the field list of that DocType is loaded
 *   eventLabel(name)              translated event label
 *   relationshipLabel(doctype, name)
 */
import { describeExpression, describeFilterRows } from './workflowConditions'
import { armLabels, durationText, isBranching } from './workflowSteps'

const MAX_VALUE_LENGTH = 80
const SIMPLE_FIELDTYPES = [
  'Data',
  'Select',
  'Link',
  'Int',
  'Float',
  'Currency',
  'Percent',
  'Check',
]
const FIELD_NAME_PARAM = /(^|_)field$/
const SYSTEM_FIELDS = [
  'name',
  'owner',
  'creation',
  'modified',
  'modified_by',
  'docstatus',
  'idx',
]
const TEMPLATE_PART = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g
const HAS_TEMPLATE = /\{\{|\{%/
const NOW_EXPRESSION =
  /^\{\{\s*(?:frappe\.utils\.)?(now|now_datetime|nowdate|today)\(\)\s*\}\}$/

/** The plain-words reading of one step. Always `{ title, lines, notice, full }`. */
export function summaryFor(step, ctx = {}) {
  try {
    return describeStep(step || {}, ctx)
  } catch {
    return unreadable(step || {}, ctx)
  }
}

function describeStep(step, ctx) {
  if (step.step_type === 'If') return describeCondition(step, ctx)
  if (step.step_type === 'Wait') return describeWait(step)
  if (step.step_type === 'WaitForEvent') return describeWaitForEvent(step, ctx)
  return describeAction(step, ctx)
}

function unreadable(step, ctx) {
  let title = __('Action')
  try {
    title = actionTitle(step, ctx).title
  } catch {
    // the title falls back to the generic word
  }
  return finish({
    title,
    lines: [],
    notice: __('This step cannot be described in plain words'),
  })
}

function finish({ title, lines = [], notice = '', raw = '' }) {
  const readable = lines.filter(Boolean)
  return {
    title,
    lines: readable,
    notice,
    full: [title, ...readable, raw].filter(Boolean).join('\n'),
  }
}

// --- If / Wait ---------------------------------------------------------------

function describeCondition(step, ctx) {
  const doctype = safe(() => ctx.targetDoctype?.(step))
  const labelOf = (fieldname) =>
    safe(() => ctx.fieldLabel?.(doctype, fieldname))
  const expression = String(step.step_condition || '').trim()
  const related = relatedSentence(step.related_condition, doctype, ctx)
  if (!expression)
    return finish({
      title: __('Set a condition'),
      lines: [related],
    })
  const readable = describeExpression(expression, labelOf)
  if (readable) return finish({ title: readable, lines: [related] })
  return finish({
    title: __('Custom (Python) condition'),
    lines: [related],
    raw: expression,
  })
}

/** The related-records half of a condition, as one short sentence; empty when there is none. */
function relatedSentence(text, doctype, ctx) {
  if (!text) return ''
  const condition = parseObject(text)
  if (!condition) return __('Related-records condition')
  const label =
    safe(() => ctx.relationshipLabel?.(doctype, condition.relationship)) ||
    condition.relationship ||
    ''
  if (condition.type === 'RelatedNotExists')
    return label
      ? __('No matching related {0}', [label])
      : __('Related-records condition')
  if (condition.type === 'RelatedExists')
    return label
      ? __('Has matching related {0}', [label])
      : __('Related-records condition')
  return __('Related-records condition')
}

function describeWait(step) {
  const { value, unit } = parseObject(step.params) || {}
  return finish({
    title: value
      ? __('Wait {0}', [durationText(value, unit || 'Minutes')])
      : __('Pause the run'),
  })
}

function describeWaitForEvent(step, ctx) {
  const params = parseObject(step.params) || {}
  const timeout = params.timeout_value
    ? __('Waits at most {0}', [
        durationText(params.timeout_value, params.timeout_unit || 'Days'),
      ])
    : ''
  return finish({
    title: params.event_name
      ? safe(() => ctx.eventLabel?.(params.event_name)) || __('Pick an event')
      : __('Pick an event'),
    lines: [timeout],
  })
}

// --- actions -------------------------------------------------------------------

function describeAction(step, ctx) {
  const { title, schema, missing } = actionTitle(step, ctx)
  const params = parseObject(step.params) || {}
  const fields = fieldReader(step, ctx)
  const writer = ACTION_SUMMARIES[step.action_type]
  const result = writer
    ? writer({ params, schema, fields })
    : genericSummary({ params, schema, fields })
  const notices = [
    missing ? __('The definition of this action is not available') : '',
    ...fields.notices,
  ]
  return finish({
    title,
    lines: result.lines,
    notice: notices.find(Boolean) || '',
  })
}

function actionTitle(step, ctx) {
  if (!step.action_type) return { title: __('Configure action') }
  const schema = safe(() => ctx.actionSchema?.(step.action_type))
  if (schema?.label) return { title: schema.label, schema }
  return { title: humanizeId(step.action_type), missing: true }
}

/** `SendCRMEmail` -> "Send CRM Email": a readable stand-in while the definition is not loaded. */
export function humanizeId(id) {
  const words = String(id || '')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_.]+/g, ' ')
    .trim()
  return words ? __(words) : ''
}

/** Reads field names against the DocType the step acts on, and notes the ones that are gone. */
function fieldReader(step, ctx) {
  const doctype = safe(() => ctx.targetDoctype?.(step))
  const notices = []
  return {
    doctype,
    notices,
    label(fieldname) {
      if (!fieldname) return ''
      const known = safe(() => ctx.fieldLabel?.(doctype, fieldname))
      if (known) return known
      const loaded = safe(() => ctx.hasFields?.(doctype))
      if (loaded && !SYSTEM_FIELDS.includes(fieldname))
        notices.push(__('Field {0} no longer exists', [fieldname]))
      return String(fieldname)
    },
  }
}

const ACTION_SUMMARIES = {
  SetFieldValue: ({ params, fields }) => ({
    lines: setFieldLines(params, fields),
  }),
  IncrementFieldValue: ({ params, fields }) => ({
    lines: [
      params.field
        ? __('Increase {0} by {1}', [
            fields.label(params.field),
            valueText(params.amount),
          ])
        : '',
    ],
  }),
  CreateDocument: ({ params }) => ({ lines: createDocumentLines(params) }),
  SendNotification: ({ params }) => ({
    lines: [
      recipientsLine(params.recipients),
      params.email_template
        ? __('Template: {0}', [valueText(params.email_template)])
        : '',
      params.subject ? __('Subject: {0}', [valueText(params.subject)]) : '',
    ],
  }),
  AssignToUser: ({ params }) => ({ lines: [recipientsLine(params.assign_to)] }),
  CallWebhook: ({ params }) => ({
    lines: [
      [params.method || 'POST', hostOf(params.url)].filter(Boolean).join(' '),
    ],
  }),
  RunScript: ({ params }) => ({
    lines: [
      params.server_script
        ? __('Server Script: {0}', [valueText(params.server_script)])
        : params.script
          ? __('Inline script')
          : '',
    ],
  }),
  AdjustLeadScore: ({ params }) => ({
    lines: [
      signed(params.amount),
      params.reason ? __('Reason: {0}', [valueText(params.reason)]) : '',
    ],
  }),
  SetLeadTemperature: ({ params, schema }) => ({
    lines: [
      params.temperature
        ? `${paramLabel(schema, 'temperature', __('Temperature'))}: ${optionText(params.temperature)}`
        : '',
    ],
  }),
  ConvertLeadToDeal: ({ params }) => ({
    lines: [
      params.if_converted
        ? __('If already converted: {0}', [optionText(params.if_converted)])
        : '',
    ],
  }),
  SendCRMEmail: ({ params }) => ({
    lines: [
      params.email_template
        ? __('Template: {0}', [valueText(params.email_template)])
        : params.subject
          ? __('Subject: {0}', [valueText(params.subject)])
          : '',
      __("To: the record's email address"),
      params.sender ? __('Send as: {0}', [valueText(params.sender)]) : '',
    ],
  }),
  SendCRMNotification: ({ params }) => ({
    lines: [
      params.notification_text ? valueText(params.notification_text) : '',
      recipientsLine(params.recipients),
    ],
  }),
}

/** Every `field = value` pair a Set Field Value step writes, whichever shape it was saved in. */
function setFieldLines(params, fields) {
  const pairs = []
  if (params.field) pairs.push([params.field, params.value])
  if (params.values && typeof params.values === 'object')
    pairs.push(...Object.entries(params.values))
  const shown = pairs
    .slice(0, 2)
    .map(([field, value]) => `${fields.label(field)} = ${valueText(value)}`)
  if (pairs.length > 2) shown.push(__('+{0} more', [pairs.length - 2]))
  return shown
}

function createDocumentLines(params) {
  const values =
    params.values && typeof params.values === 'object' ? params.values : {}
  const headline =
    values.title ??
    values.subject ??
    values.name ??
    values.description ??
    Object.values(values)[0]
  return [
    params.doctype ? __(params.doctype) : '',
    headline === undefined ? '' : valueText(headline),
  ]
}

function signed(amount) {
  const number = Number(amount)
  if (
    amount === undefined ||
    amount === null ||
    amount === '' ||
    Number.isNaN(number)
  )
    return ''
  return number > 0 ? `+${number}` : String(number)
}

function hostOf(url) {
  const text = String(url || '')
  if (!text || HAS_TEMPLATE.test(text))
    return text ? __('a calculated value') : ''
  try {
    return new URL(text).host || text
  } catch {
    return text
  }
}

function recipientsLine(value) {
  const items = asList(value)
    .map((item) => valueText(item))
    .filter(Boolean)
  return items.length ? __('To: {0}', [items.join(', ')]) : ''
}

function asList(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed
    } catch {
      // a bare string is one item
    }
  }
  return value === undefined || value === null || value === '' ? [] : [value]
}

/** The schema's own words: params flagged `summary`, else the first two simple params. */
function genericSummary({ params, schema, fields }) {
  const all = Array.isArray(schema?.params_schema) ? schema.params_schema : []
  const flagged = all.filter((param) => param?.summary)
  const chosen = flagged.length
    ? flagged
    : all.filter((param) => SIMPLE_FIELDTYPES.includes(param?.fieldtype))
  const lines = chosen
    .map((param) => genericLine(param, params[param.fieldname], fields))
    .filter(Boolean)
  return { lines: lines.slice(0, flagged.length ? 3 : 2) }
}

function genericLine(param, value, fields) {
  if (value === undefined || value === null || value === '') return ''
  const label = param.label || humanizeId(param.fieldname)
  if (param.fieldtype === 'Select')
    return `${label}: ${
      !param.options && FIELD_NAME_PARAM.test(param.fieldname)
        ? fields.label(value)
        : optionText(value)
    }`
  return `${label}: ${valueText(value, param.fieldtype)}`
}

function paramLabel(schema, fieldname, fallback) {
  const param = (schema?.params_schema || []).find(
    (item) => item?.fieldname === fieldname,
  )
  return param?.label || fallback
}

// --- trigger -------------------------------------------------------------------

/** What starts the flow, as short lines under the trigger's name. Never throws, may be empty. */
export function triggerLines(doc, ctx = {}) {
  try {
    return describeTrigger(doc || {}, ctx)
  } catch {
    return []
  }
}

function describeTrigger(doc, ctx) {
  if (!doc.trigger_type) return []
  const doctype = doc.document_type
  const labelOf = (fieldname) =>
    safe(() => ctx.fieldLabel?.(doctype, fieldname))
  return [
    doctype ? __('on {0}', [__(doctype)]) : '',
    triggerDetail(doc, labelOf),
    onlyWhen(doc, labelOf),
  ].filter(Boolean)
}

function triggerDetail(doc, labelOf) {
  if (doc.trigger_type === 'Field Value Changed' && doc.trigger_field) {
    const field = labelOf(doc.trigger_field) || doc.trigger_field
    if (doc.from_value && doc.to_value)
      return __('{0} changes from {1} to {2}', [
        field,
        doc.from_value,
        doc.to_value,
      ])
    if (doc.to_value) return __('{0} changes to {1}', [field, doc.to_value])
    if (doc.from_value)
      return __('{0} changes from {1}', [field, doc.from_value])
    return __('{0} changes', [field])
  }
  if (doc.trigger_type === 'Scheduled' && doc.cron_expression)
    return __('Schedule: {0}', [doc.cron_expression])
  if (doc.trigger_type === 'Date Based' && doc.date_field)
    return __('Date field: {0}', [labelOf(doc.date_field) || doc.date_field])
  return ''
}

/** The flow's own filters and condition: what a record must match before a run starts. */
function onlyWhen(doc, labelOf) {
  const parts = []
  const filters = describeFilterRows(parseList(doc.filters), labelOf)
  if (filters) parts.push(filters)
  const condition = String(doc.condition || '').trim()
  if (condition)
    parts.push(
      describeExpression(condition, labelOf) || __('Custom (Python) condition'),
    )
  return parts.length
    ? __('Only when: {0}', [parts.join(` ${__('and')} `)])
    : ''
}

function parseList(value) {
  if (Array.isArray(value)) return value
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// --- overview ------------------------------------------------------------------

/**
 * The flow as a numbered, nested list: "1", "3.2", "3.1.1". Arms that lead nowhere are left
 * out, so a wait with no branches is a plain step. Items keep their `step` so the view can
 * pick the step's icon.
 */
export function outlineItems(nodes, ctx = {}, prefix = '', offset = 0) {
  return (nodes || []).map((node, index) => {
    const number = [prefix, offset + index + 1].filter(Boolean).join('.')
    return {
      id: node._id ?? number,
      number,
      step: node,
      stepKey: node.step_key || '',
      ...summaryFor(node, ctx),
      arms: outlineArms(node, ctx, number),
    }
  })
}

/** Both arms number on from one another (3.1, 3.2, 3.3), so a number names exactly one step. */
function outlineArms(node, ctx, number) {
  if (!isBranching(node)) return []
  const labels = armLabels(node)
  let offset = 0
  return ['If', 'Else']
    .map((name) => {
      const items = outlineItems(node.children?.[name], ctx, number, offset)
      offset += items.length
      return { name, label: labels[name], items }
    })
    .filter((arm) => arm.items.length)
}

// --- values --------------------------------------------------------------------

/** A stored option shown in the page language; what is saved stays the identifier. */
function optionText(value) {
  return typeof value === 'string' && value ? __(value) : valueText(value)
}

/**
 * A stored value as a short phrase. Templates never show as code: a value that is only an
 * expression reads "a calculated value", and one mixed with text keeps the text around "...".
 */
export function valueText(value, fieldtype = '') {
  if (value === undefined || value === null || value === '')
    return __('(empty)')
  if (fieldtype === 'Check' || typeof value === 'boolean')
    return checkText(value)
  if (Array.isArray(value))
    return value.map((item) => valueText(item)).join(', ')
  if (typeof value === 'object')
    return __('{0} entries', [Object.keys(value).length])
  return shorten(templateText(plainText(String(value))))
}

function checkText(value) {
  return [1, '1', true, 'true', 'Yes'].includes(value) ? __('Yes') : __('No')
}

function templateText(text) {
  const now = text.trim().match(NOW_EXPRESSION)
  if (now)
    return ['now', 'now_datetime'].includes(now[1])
      ? __('the current time')
      : __('the current date')
  if (!HAS_TEMPLATE.test(text)) return text
  const rest = text.replace(TEMPLATE_PART, '').trim()
  if (!rest) return __('a calculated value')
  return text.replace(TEMPLATE_PART, '…')
}

/** A rich-text value as the words in it. */
function plainText(text) {
  const stripped = /<[a-z][\s\S]*>/i.test(text)
    ? text.replace(/<[^>]*>/g, ' ')
    : text
  return stripped.replace(/\s+/g, ' ').trim()
}

function shorten(text) {
  return text.length > MAX_VALUE_LENGTH
    ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…`
    : text
}

// --- helpers -------------------------------------------------------------------

function parseObject(text) {
  if (text && typeof text === 'object') return text
  try {
    const parsed = JSON.parse(text || '{}')
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function safe(read) {
  try {
    return read()
  } catch {
    return null
  }
}

/**
 * The lines a card has room for: when there are more, the last visible one says how many are
 * left. The complete list stays available to the tooltip and the overview.
 */
export function cardLines(lines, room = 3) {
  if (lines.length <= room) return lines
  return [
    ...lines.slice(0, room - 1),
    __('+{0} more', [lines.length - room + 1]),
  ]
}
