import { describe, expect, it } from 'vitest'
import { colors, parseColor } from '../../src/utils/index.js'

describe('parseColor', () => {
  it('maps every colour to a semantic ink token, never a literal palette class', () => {
    for (const color of colors) {
      expect(parseColor(color)).toMatch(/^!text-ink-[a-z]+-\d+$/)
    }
  })

  it('keeps the previous steps: 6 by default, 7 for gray and green, gray-9 for black', () => {
    expect(parseColor('pink')).toBe('!text-ink-pink-6')
    expect(parseColor('violet')).toBe('!text-ink-violet-6')
    expect(parseColor('gray')).toBe('!text-ink-gray-7')
    expect(parseColor('green')).toBe('!text-ink-green-7')
    expect(parseColor('black')).toBe('!text-ink-gray-9')
  })
})
