import { call } from 'frappe-ui'
import { reactive } from 'vue'

/**
 * Registered triggers, relationships, fields and actions, cached per DocType. A step targeting
 * a relationship alias needs the capabilities of that alias' DocType, not the flow's, so the
 * builder loads one entry per target it can reach.
 */
const cache = reactive({})
const pending = new Set()

/**
 * What this builder offers of an action's params, where it offers less than the framework
 * defines. A script step is pointed at a Server Script here; Python is written and reviewed
 * in the desk, where the roles that may author it live.
 */
const OFFERED_PARAMS = { RunScript: ['server_script'] }

export function capabilitiesFor(doctype) {
  return doctype ? cache[doctype] || null : null
}

export async function loadCapabilities(doctype) {
  if (!doctype || cache[doctype] || pending.has(doctype)) return
  pending.add(doctype)
  try {
    cache[doctype] = offeredHere(
      await call('frappe.automation_engine.api.get_automation_capabilities', {
        doctype,
      }),
    )
  } finally {
    pending.delete(doctype)
  }
}

/**
 * Everything a read-only view of a flow needs from the registry: the trigger's DocType first
 * (it knows the actions that name the aliases), then each DocType a step can act on. A failed
 * load leaves the technical names, so callers may ignore the error.
 */
export async function loadFlowCapabilities(doc) {
  await loadCapabilities(doc.document_type)
  const targets = aliasTargets(
    doc.document_type,
    parseList(doc.relationships),
    doc.actions || [],
  )
  await Promise.all(targets.map((target) => loadCapabilities(target.doctype)))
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

function offeredHere(capabilities) {
  return translateCapabilities({
    ...capabilities,
    actions: (capabilities.actions || []).map(offeredParams),
  })
}

/** The page language's text for a server-side label; the stored identifier is never touched. */
export function translateLabel(text) {
  return typeof text === 'string' && text ? __(text) : text
}

function translated(item, keys) {
  if (!item || typeof item !== 'object') return item
  const copy = { ...item }
  keys.forEach((key) => {
    if (key in copy) copy[key] = translateLabel(copy[key])
  })
  return copy
}

function translatedEvent(event) {
  const copy = translated(event, ['label', 'description'])
  if (Array.isArray(copy?.correlation_options)) {
    copy.correlation_options = copy.correlation_options.map((option) =>
      translated(option, ['label']),
    )
  }
  return copy
}

function translatedAction(action) {
  const copy = translated(action, ['label', 'description', 'app_title'])
  if (Array.isArray(copy?.params_schema)) {
    copy.params_schema = copy.params_schema.map((param) =>
      translated(param, ['label', 'description']),
    )
  }
  return copy
}

/**
 * Every text the editor shows from the registry (action, parameter, event, relationship and
 * field labels, descriptions, app titles) goes through `__()` here, once, so cards, block
 * list, inspectors and summaries all read the page language. Values and identifiers stay as
 * stored (rule 12). Select option values are translated where they are displayed
 * (`selectChoices`), because they are also what is saved. A missing translation leaves the
 * original text, never an empty one.
 */
export function translateCapabilities(capabilities) {
  if (!capabilities || typeof capabilities !== 'object') return capabilities
  const result = { ...capabilities }
  Object.entries(TRANSLATED_LISTS).forEach(([key, translate]) => {
    if (Array.isArray(result[key])) result[key] = result[key].map(translate)
  })
  return result
}

const translatedLabel = (item) => translated(item, ['label'])

const TRANSLATED_LISTS = {
  actions: translatedAction,
  custom_events: translatedEvent,
  trigger_events: translatedEvent,
  relationships: translatedLabel,
  fields: translatedLabel,
}

/** A Select parameter's newline-separated options as `{label, value}` choices. */
export function selectChoices(options) {
  return String(options || '')
    .split('\n')
    .filter(Boolean)
    .map((option) => ({ label: translateLabel(option), value: option }))
}

function offeredParams(action) {
  const offered = OFFERED_PARAMS[action.action_type]
  if (!offered) return action
  return {
    ...action,
    params_schema: (action.params_schema || []).filter((param) =>
      offered.includes(param.fieldname),
    ),
  }
}

export function relationshipDefinition(doctype, relationship) {
  return (capabilitiesFor(doctype)?.relationships || []).find(
    (item) => item.name === relationship,
  )
}

export function actionSchema(doctype, actionType) {
  if (!actionType) return null
  const scoped = (capabilitiesFor(doctype)?.actions || []).find(
    (a) => a.action_type === actionType,
  )
  return scoped || anyActionSchema(actionType)
}

/**
 * Events are global like actions. The registered label (already translated), or the event's
 * own name made readable when no loaded DocType offers it, so a card never shows an id.
 */
export function eventLabel(eventName) {
  if (!eventName) return ''
  for (const capabilities of Object.values(cache)) {
    const match = [
      ...(capabilities.custom_events || []),
      ...(capabilities.trigger_events || []),
    ].find((event) => event.value === eventName)
    if (match?.label) return match.label
  }
  const words = String(eventName).split('.').pop().replace(/_/g, ' ')
  return translateLabel(words.charAt(0).toUpperCase() + words.slice(1))
}

/** Action definitions are global; only their availability is scoped to a DocType. */
function anyActionSchema(actionType) {
  for (const capabilities of Object.values(cache)) {
    const match = (capabilities.actions || []).find(
      (a) => a.action_type === actionType,
    )
    if (match) return match
  }
  return null
}

/**
 * Every record alias a step may target: the trigger, the flow's predeclared relationship
 * aliases, and the destination aliases of steps that run earlier.
 */
export function aliasTargets(
  documentType,
  relationships = [],
  earlierSteps = [],
) {
  const targets = [
    { alias: 'trigger', doctype: documentType, label: __('Trigger record') },
  ]
  relationships.forEach((item) => addRelationshipAlias(targets, item))
  earlierSteps.forEach((step) => addOutputAlias(targets, step))
  return targets
}

function addRelationshipAlias(targets, item) {
  if (!item.alias || !item.relationship) return
  const source = targets.find(
    (target) => target.alias === (item.source || 'trigger'),
  )
  const definition = relationshipDefinition(source?.doctype, item.relationship)
  targets.push({
    alias: item.alias,
    doctype: item.target_doctype || resolvedTarget(definition),
    label: definition?.label || item.relationship,
    choices: definition?.target_doctypes || [],
  })
}

/**
 * A relationship may allow several DocTypes (a dynamic reference narrowed to a few). One
 * choice needs no asking; more than one stays unknown until the flow picks, because the
 * builder can't offer actions or fields without knowing which DocType it is dealing with.
 */
function resolvedTarget(definition) {
  if (definition?.target_doctype) return definition.target_doctype
  const choices = definition?.target_doctypes || []
  return choices.length === 1 ? choices[0] : null
}

function addOutputAlias(targets, step) {
  if (!step.output_alias) return
  const action = actionSchema(null, step.action_type)
  const declared = action?.output_schema?.destination_reference?.doctype
  targets.push({
    alias: step.output_alias,
    doctype:
      (declared === 'Dynamic' ? stepParams(step).doctype : declared) || null,
    label: __('Output of {0}', [
      step.step_key || action?.label || step.action_type,
    ]),
  })
}

export function stepParams(step) {
  try {
    return JSON.parse(step.params || '{}')
  } catch {
    return {}
  }
}
