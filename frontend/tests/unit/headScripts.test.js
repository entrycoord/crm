import { describe, expect, it } from 'vitest'
import headScripts, {
  addHeadScripts,
  HEAD_SCRIPTS_JINJA,
} from '../../vite-plugins/headScripts.js'

describe('headScripts vite plugin', () => {
  const html =
    '<html><head><script type="module" src="/a.js"></script></head><body></body></html>'

  it('adds the jinja loop last in <head>, after the app assets', () => {
    const out = addHeadScripts(html)
    expect(out.indexOf(HEAD_SCRIPTS_JINJA)).toBeGreaterThan(
      out.indexOf('/a.js'),
    )
    expect(out).toContain(`${HEAD_SCRIPTS_JINJA}</head>`)
  })

  it('escapes the src, defers the script and tolerates a missing variable', () => {
    expect(HEAD_SCRIPTS_JINJA).toContain('src="{{ src | e }}" defer')
    expect(HEAD_SCRIPTS_JINJA).toContain('head_scripts or []')
  })

  it('runs after vite injected the built assets, and only in production builds', () => {
    const { transformIndexHtml } = headScripts()
    expect(transformIndexHtml.order).toBe('post')
    expect(transformIndexHtml.handler(html, { server: {} })).toBe(html)
    expect(transformIndexHtml.handler(html, {})).toContain(HEAD_SCRIPTS_JINJA)
  })

  it('fails loudly when the template has no </head>', () => {
    expect(() => addHeadScripts('<html></html>')).toThrow()
  })
})
