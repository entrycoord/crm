import { describe, expect, it } from 'vitest'
import { dedupeDescription } from '../../src/utils/linkOption.js'

describe('dedupeDescription', () => {
  it('drops a description that only repeats the label or value', () => {
    expect(dedupeDescription('ACME', 'ACME', 'ACME')).toBe('')
    expect(dedupeDescription('Basic', 'cat-1', 'basic')).toBe('')
    expect(dedupeDescription('A', 'cat-1', 'cat-1')).toBe('')
  })

  it('strips the repeated label in front of the real description', () => {
    expect(
      dedupeDescription('EGYEDI', 'EGYEDI', 'EGYEDI, Önálló kategória'),
    ).toBe('Önálló kategória')
    expect(
      dedupeDescription('Kovács', 'u1', 'Kovács; kovacs@example.com'),
    ).toBe('kovacs@example.com')
  })

  it('keeps unrelated descriptions and survives empty or odd input', () => {
    expect(dedupeDescription('A', 'a', 'something else')).toBe('something else')
    expect(dedupeDescription('A', 'a', '')).toBe('')
    expect(dedupeDescription(undefined, undefined, undefined)).toBe('')
    expect(dedupeDescription('a.b(c)', 'x', 'a.b(c), detail')).toBe('detail')
  })
})
