// Renders the scripts collected by the `crm_head_scripts` hook
// (crm/utils/head_stylesheets.py, passed to the template as `head_scripts`)
// as deferred <script src> tags at the very end of <head> in the built Jinja
// template (crm/www/crm.html). 'post' like headStylesheets, so the tags come
// after the CRM's own assets; `defer` keeps them from blocking the first render.
export const HEAD_SCRIPTS_JINJA = `{% for src in head_scripts or [] %}<script src="{{ src | e }}" defer></script>{% endfor %}`

export function addHeadScripts(html) {
  const end = html.lastIndexOf('</head>')
  if (end === -1) throw new Error('headScripts: no </head> in index.html')
  return html.slice(0, end) + HEAD_SCRIPTS_JINJA + html.slice(end)
}

export default function headScripts() {
  return {
    name: 'crm-head-scripts',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        // context.server is set in dev mode, which has no Jinja rendering
        return context.server ? html : addHeadScripts(html)
      },
    },
  }
}
