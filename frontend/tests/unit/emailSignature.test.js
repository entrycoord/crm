import { describe, it, expect } from 'vitest'
import { withoutSignature } from '@/utils/emailSignature'

describe('withoutSignature', () => {
  it('takes the signature the server added out of a restored draft', () => {
    const html =
      '<p>Hello</p><br><div class="signature" data-email-signature="user"><p>Regards</p></div>'
    expect(withoutSignature(html)).toBe('<p>Hello</p>')
  })

  it('keeps the quoted mail that follows the signature', () => {
    const html =
      '<p>Hello</p><br><div class="signature" data-email-signature="account"><p>Team</p></div><p class="reply-to-content"></p><blockquote>Earlier</blockquote>'
    expect(withoutSignature(html)).toBe(
      '<p>Hello</p><p class="reply-to-content"></p><blockquote>Earlier</blockquote>',
    )
  })

  it('leaves a draft without a marked signature as it is', () => {
    expect(withoutSignature('<p>Hello</p>')).toBe('<p>Hello</p>')
    expect(withoutSignature('')).toBe('')
    expect(withoutSignature(undefined)).toBe('')
  })
})
