// Renders the stylesheets collected by the `crm_head_stylesheets` hook
// (crm/utils/head_stylesheets.py, passed to the template as `head_stylesheets`)
// as <link> tags at the very end of <head> in the built Jinja template
// (crm/www/crm.html). Vite appends the app's own CSS to <head> at build time,
// so the tags can only be added after it ('post'): they then come later in
// document order than the CRM CSS and win ties, and they block rendering, so
// there is no flash of the unthemed page.
export const HEAD_STYLESHEETS_JINJA = `{% for href in head_stylesheets or [] %}<link rel="stylesheet" href="{{ href | e }}">{% endfor %}`

export function addHeadStylesheets(html) {
  const end = html.lastIndexOf('</head>')
  if (end === -1) throw new Error('headStylesheets: no </head> in index.html')
  return html.slice(0, end) + HEAD_STYLESHEETS_JINJA + html.slice(end)
}

export default function headStylesheets() {
  return {
    name: 'crm-head-stylesheets',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        // context.server is set in dev mode, which has no Jinja rendering
        return context.server ? html : addHeadStylesheets(html)
      },
    },
  }
}
