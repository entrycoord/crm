import { describe, expect, it } from 'vitest'
import { recordErrorTexts } from '@/utils/recordError'

describe('recordErrorTexts', () => {
  it('a permission error gets the plain sentence, not the framework text', () => {
    const texts = recordErrorTexts({
      exc_type: 'PermissionError',
      messages: ['Not permitted via controller permission check'],
    })
    expect(texts.title).toBe('No permission')
    expect(texts.message).toBe(
      'You do not have permission to open this record.',
    )
  })

  it('a missing document keeps the server message', () => {
    expect(
      recordErrorTexts({ exc_type: 'DoesNotExistError', messages: ['Gone'] }),
    ).toEqual({ title: 'Document not found', message: 'Gone' })
  })

  it('any other error: generic title, server message, fallback without one', () => {
    expect(recordErrorTexts({ messages: ['Boom'] })).toEqual({
      title: 'Error occurred',
      message: 'Boom',
    })
    expect(recordErrorTexts({})).toEqual({
      title: 'Error occurred',
      message: 'An error occurred',
    })
  })

  it('translates through the given function', () => {
    expect(recordErrorTexts({}, (text) => `T:${text}`).title).toBe(
      'T:Error occurred',
    )
  })
})
