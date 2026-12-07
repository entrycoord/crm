// Localises the English operator and choice labels the framework's condition
// builder and filter hard-code (Equals, Not equals, Is, Is not, Set, Not Set,
// Last Week, ...). The framework's own text goes through `__()`, but these labels
// are module-level constants built once, in whatever language was current.
//
// The option objects are shared (every field type reuses the same `EQUALS`, `IS`,
// `SET_OPTIONS`, ...), so giving each a `label` getter that translates at read time
// localises every operator list and every Set/Not Set and time-span select, with no
// change to the framework. The stored `value` (`equals`, `is not`, `set`) never
// changes. Same technique as `localizeEditorPresets` in `frappeUiI18n.ts`.
//
// Built on the framework's internals, which are not public API, so a framework
// change can break the lookup: every step is guarded, an unreachable list is
// skipped and reported in `skipped`, and the English labels stay (never an
// error, never an empty label). The unit test fails loudly in that case.

export type Translate = (message: string) => string

interface LabelledOption {
  label: string
  value: string
}

/** The framework functions that hand out the shared option objects. */
export interface FrameworkFilterSources {
  getOperators: (fieldtype: string, fieldname?: string) => LabelledOption[]
  conditionOperators: (
    fieldtype: string,
    fieldname?: string,
  ) => LabelledOption[]
  valueControl: (filter: {
    operator: string
    field: { fieldname: string; fieldtype: string }
  }) => { props?: { options?: LabelledOption[] } }
}

export interface FrameworkFiltersI18nHandle {
  /** Option objects whose label is now translated. */
  count: number
  /** Source labels (English msgids) that were localised, sorted. */
  msgids: string[]
  /** Option lists that could not be reached (framework changed); labels stay English. */
  skipped: string[]
  /** Put the original labels back. */
  restore: () => void
}

const INSTALLED = Symbol.for('crm.frameworkFiltersI18n.installed')

const FIELDTYPES = [
  'Data',
  'Small Text',
  'Int',
  'Float',
  'Currency',
  'Percent',
  'Select',
  'Link',
  'Dynamic Link',
  'Check',
  'Duration',
  'Date',
  'Datetime',
  'Rating',
]

function defaultTranslate(message: string): string {
  const fn = (globalThis as { __?: Translate }).__
  return typeof fn === 'function' ? fn(message) : message
}

function isLabelled(value: unknown): value is LabelledOption {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as LabelledOption).label === 'string' &&
    typeof (value as LabelledOption).value === 'string'
  )
}

export function localizeFrameworkFilters(
  sources: FrameworkFilterSources,
  translate: Translate = defaultTranslate,
): FrameworkFiltersI18nHandle {
  const seen = new Set<object>()
  const undo: Array<() => void> = []
  const msgids = new Set<string>()
  const skipped: string[] = []

  const localize = (option: unknown) => {
    if (!isLabelled(option) || seen.has(option)) return
    seen.add(option)
    const holder = option as unknown as Record<symbol, unknown>
    if (holder[INSTALLED]) return
    const descriptor = Object.getOwnPropertyDescriptor(option, 'label')
    if (!descriptor || !descriptor.configurable || !('value' in descriptor))
      return

    let source = option.label
    msgids.add(source)
    Object.defineProperty(option, 'label', {
      configurable: true,
      enumerable: true,
      get: () => translate(source),
      set: (next: string) => {
        source = next
      },
    })
    holder[INSTALLED] = true
    undo.push(() => {
      Object.defineProperty(option, 'label', {
        configurable: true,
        enumerable: true,
        writable: true,
        value: source,
      })
      delete holder[INSTALLED]
    })
  }

  const reach = (name: string, read: () => unknown) => {
    try {
      const list = read()
      if (!Array.isArray(list) || !list.length) skipped.push(name)
      else list.forEach(localize)
    } catch {
      skipped.push(name)
    }
  }

  FIELDTYPES.forEach((fieldtype) => {
    reach(`getOperators(${fieldtype})`, () => sources.getOperators(fieldtype))
    reach(`conditionOperators(${fieldtype})`, () =>
      sources.conditionOperators(fieldtype),
    )
  })
  reach('getOperators(_assign)', () => sources.getOperators('Data', '_assign'))
  ;['is', 'timespan'].forEach((operator) =>
    reach(
      `valueControl(${operator})`,
      () =>
        sources.valueControl({
          operator,
          field: { fieldname: 'x', fieldtype: 'Data' },
        }).props?.options,
    ),
  )

  return {
    count: undo.length,
    msgids: [...msgids].sort(),
    skipped,
    restore: () => undo.splice(0).forEach((fn) => fn()),
  }
}

let active: FrameworkFiltersI18nHandle | null = null

/**
 * App-boot hook (main.js). Does nothing if `window.__disableFrappeUiI18n` is
 * truthy, and installs only once.
 */
export function installFrameworkFiltersI18n(
  sources: FrameworkFilterSources,
  translate?: Translate,
): FrameworkFiltersI18nHandle | null {
  if (
    (globalThis as { __disableFrappeUiI18n?: boolean }).__disableFrappeUiI18n
  ) {
    return null
  }
  if (active) return active
  active = localizeFrameworkFilters(sources, translate)
  const restore = active.restore
  active.restore = () => {
    restore()
    active = null
  }
  return active
}
