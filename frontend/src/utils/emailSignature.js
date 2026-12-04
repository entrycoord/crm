// The server adds the signature of an email (crm.api.signature) inside <div data-email-signature>.
// A draft that went out earlier (a cancelled scheduled email) carries it already; the composer
// shows the signature as a preview instead, so it is taken out of the body again.
export function withoutSignature(html) {
  if (!html || !html.includes('data-email-signature')) return html || ''
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('[data-email-signature]').forEach((signature) => {
    const before = signature.previousElementSibling
    if (before?.tagName === 'BR') before.remove()
    signature.remove()
  })
  return doc.body.innerHTML
}
