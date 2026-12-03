import { describe, expect, it } from 'vitest'
import headStylesheets, {
  addHeadStylesheets,
  HEAD_STYLESHEETS_JINJA,
} from '../../vite-plugins/headStylesheets.js'

describe('headStylesheets vite plugin', () => {
  const html =
    '<html><head><link rel="stylesheet" href="/a.css"></head><body></body></html>'

  it('adds the jinja loop last in <head>, after the app css', () => {
    const out = addHeadStylesheets(html)
    expect(out.indexOf(HEAD_STYLESHEETS_JINJA)).toBeGreaterThan(
      out.indexOf('/a.css'),
    )
    expect(out).toContain(`${HEAD_STYLESHEETS_JINJA}</head>`)
  })

  it('escapes the href and tolerates a missing variable', () => {
    expect(HEAD_STYLESHEETS_JINJA).toContain('{{ href | e }}')
    expect(HEAD_STYLESHEETS_JINJA).toContain('head_stylesheets or []')
  })

  it('runs after vite injected the built assets, and only in production builds', () => {
    const { transformIndexHtml } = headStylesheets()
    expect(transformIndexHtml.order).toBe('post')
    expect(transformIndexHtml.handler(html, { server: {} })).toBe(html)
    expect(transformIndexHtml.handler(html, {})).toContain(
      HEAD_STYLESHEETS_JINJA,
    )
  })

  it('fails loudly when the template has no </head>', () => {
    expect(() => addHeadStylesheets('<html></html>')).toThrow()
  })
})
