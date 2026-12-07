import { parse as parseSfc } from '@vue/compiler-sfc'
import { parse as parseTemplate } from '@vue/compiler-dom'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { HOST_FRAPPE_UI_NAMES } from '../../src/extensions/hostApi.js'

// Rules for the source of extension bundles (pages that other apps load into the CRM,
// src/extensions/README.md). Used by tests/unit/extensionSourceGuard.test.js.
//   1. no raw <input>/<select>/<textarea> (file pickers excepted): use ctx.components
//      (Link, Autocomplete, Checklist, TextEditor, ...) or frappe-ui's FormControl, so the
//      CRM's fixes (no sideways scroll, translated labels, ...) reach the page
//   2. a bundle may only import from 'frappe-ui' what the host hands over
//      (HOST_FRAPPE_UI_NAMES); its build maps the package to window.crmExtensionHost

const NODE_ELEMENT = 1
const NODE_DIRECTIVE = 7
const RAW_CONTROLS = new Set(['input', 'select', 'textarea'])

export function sourceFiles(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules') return []
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(vue|js|ts)$/.test(name) ? [path] : []
  })
}

function isFileInput(node) {
  return node.props.some(
    (p) =>
      p.type !== NODE_DIRECTIVE &&
      p.name === 'type' &&
      p.value?.content === 'file',
  )
}

function walk(node, visit) {
  if (node.type === NODE_ELEMENT) visit(node)
  for (const child of node.children || []) walk(child, visit)
}

/** [{ line, tag }] for raw form controls in the template of one .vue source */
export function rawControls(source) {
  const { descriptor } = parseSfc(source)
  const template = descriptor.template
  if (!template) return []
  const found = []
  walk(parseTemplate(template.content), (node) => {
    if (
      !RAW_CONTROLS.has(node.tag) ||
      (node.tag === 'input' && isFileInput(node))
    )
      return
    found.push({
      line: template.loc.start.line + node.loc.start.line - 1,
      tag: node.tag,
    })
  })
  return found
}

// One import statement (it starts a line or follows a `;`). What sits between `import` and `from`
// has no quote or `;`, so the match can never swallow an earlier import (a `vue` import above the
// `frappe-ui` one used to be read as foreign names).
const IMPORT =
  /(?:^|;)[ \t]*import(?:\s+type)?\s*([^'";]*?)\s*from\s*['"](frappe-ui(?:\/[^'"]*)?)['"]/gm

/** [{ line, name }] for frappe-ui imports the host does not provide */
export function foreignFrappeUiImports(source, allowed = HOST_FRAPPE_UI_NAMES) {
  const found = []
  for (const match of source.matchAll(IMPORT)) {
    const line = source.slice(0, match.index).split('\n').length
    if (match[2] !== 'frappe-ui') {
      found.push({ line, name: match[2] })
      continue
    }
    const named = match[1].match(/\{([\s\S]*)\}/)?.[1] ?? ''
    // `import * as x` / default imports cannot be mapped to the curated object either
    if (!named.trim()) {
      found.push({ line, name: match[1].trim() })
      continue
    }
    for (const part of named.split(',')) {
      const name = part
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]
        .trim()
      if (name && !allowed.includes(name)) found.push({ line, name })
    }
  }
  return found
}

/** All offenders of a source root: ['relative/path.vue:12 raw <input>'] */
export function scanExtensionRoot(root) {
  return sourceFiles(root).flatMap((file) => {
    const source = readFileSync(file, 'utf8')
    const rel = file.slice(root.length + 1)
    const controls = file.endsWith('.vue')
      ? rawControls(source).map(
          ({ line, tag }) => `${rel}:${line} raw <${tag}>: use ctx.components`,
        )
      : []
    const imports = foreignFrappeUiImports(source).map(
      ({ line, name }) =>
        `${rel}:${line} frappe-ui import "${name}" is not provided by the host`,
    )
    return [...controls, ...imports]
  })
}
