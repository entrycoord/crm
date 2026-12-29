// Text of a piece of HTML is read without building its elements in the page: an element of the
// live document loads its resources and runs its handlers even when it is never attached.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { htmlToText, isContentEmpty } from '@/utils'

const HOSTILE = '<p>Hello</p><audio src="x" onerror="window.__xss = 1"></audio>'

describe('htmlToText', () => {
  afterEach(() => vi.restoreAllMocks())

  it('returns the text without creating elements in the live document', () => {
    const created = vi.spyOn(document, 'createElement')
    expect(htmlToText(HOSTILE)).toBe('Hello')
    expect(isContentEmpty('<p> &nbsp; </p>')).toBe(true)
    expect(created).not.toHaveBeenCalled()
  })
})
