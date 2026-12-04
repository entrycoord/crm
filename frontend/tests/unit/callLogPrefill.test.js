import { describe, it, expect } from 'vitest'
import {
  callLogPrefill,
  layoutFieldnames,
  recordPhone,
} from '@/utils/callLogPrefill'

// like the server: a field that exists is an object, one that does not stays a name
const layout = (fields) => [
  {
    name: 'details_section',
    columns: [
      {
        name: 'c1',
        fields: fields.map((f) =>
          f.startsWith('!') ? f.slice(1) : { fieldname: f },
        ),
      },
    ],
  },
]
const ALL = layoutFieldnames(
  layout(['type', 'from', 'duration', 'to', 'status', 'caller', 'receiver']),
)

function applyTo(doc, result) {
  return { ...doc, ...result.changes }
}

describe('layoutFieldnames', () => {
  it('reads field names, with or without tabs, and ignores names of missing fields', () => {
    const tabs = [
      {
        name: 'first_tab',
        sections: [
          {
            name: 's',
            columns: [
              {
                fields: [{ fieldname: 'to' }, { fieldname: 'caller' }, 'gone'],
              },
            ],
          },
        ],
      },
    ]
    expect([...layoutFieldnames(tabs)]).toEqual(['to', 'caller'])
    expect([...layoutFieldnames(layout(['from']))]).toEqual(['from'])
  })

  it('survives an empty or broken layout', () => {
    expect(layoutFieldnames(undefined).size).toBe(0)
    expect(layoutFieldnames([null, {}, { columns: [{}] }]).size).toBe(0)
  })
})

describe('recordPhone', () => {
  it('prefers the mobile number, then the phone number', () => {
    expect(recordPhone({ mobile_no: ' 111 ', phone: '222' })).toBe('111')
    expect(recordPhone({ phone: '222' })).toBe('222')
    expect(recordPhone({})).toBe('')
    expect(recordPhone(undefined)).toBe('')
  })
})

describe('callLogPrefill', () => {
  it('fills the called number and the calling user of an outgoing call', () => {
    const result = callLogPrefill({
      doc: {},
      fieldnames: ALL,
      phone: '+36301234567',
      user: 'me@x.com',
    })
    expect(applyTo({}, result)).toEqual({
      type: 'Outgoing',
      to: '+36301234567',
      caller: 'me@x.com',
    })
    expect(result.missing).toEqual([])
  })

  it('swaps the sides of an incoming call', () => {
    const result = callLogPrefill({
      doc: { type: 'Incoming' },
      fieldnames: ALL,
      phone: '123',
      user: 'me@x.com',
    })
    expect(applyTo({ type: 'Incoming' }, result)).toEqual({
      type: 'Incoming',
      from: '123',
      receiver: 'me@x.com',
    })
  })

  it('moves the values when the type changes, and keeps what the user typed', () => {
    let doc = {}
    let applied = {}
    let result = callLogPrefill({
      doc,
      applied,
      fieldnames: ALL,
      phone: '123',
      user: 'me@x.com',
    })
    doc = applyTo(doc, result)
    applied = result.applied

    // the user types another caller, then switches to an incoming call
    doc.caller = 'other@x.com'
    doc.type = 'Incoming'
    result = callLogPrefill({
      doc,
      applied,
      fieldnames: ALL,
      phone: '123',
      user: 'me@x.com',
    })
    doc = applyTo(doc, result)
    expect(doc).toMatchObject({
      type: 'Incoming',
      from: '123',
      receiver: 'me@x.com',
      caller: 'other@x.com',
      to: '',
    })
  })

  it('does not overwrite a field that already has a value', () => {
    const result = callLogPrefill({
      doc: { type: 'Outgoing', to: '999', caller: 'a@x.com' },
      fieldnames: ALL,
      phone: '123',
      user: 'me@x.com',
    })
    expect(result.changes).toEqual({})
  })

  it('leaves the number empty when the record has no phone', () => {
    const result = callLogPrefill({
      doc: {},
      fieldnames: ALL,
      phone: '',
      user: 'me@x.com',
    })
    expect(applyTo({}, result)).toEqual({
      type: 'Outgoing',
      caller: 'me@x.com',
    })
    expect(result.missing).toEqual([])
  })

  it('skips fields that are not on the layout and reports them', () => {
    const fieldnames = layoutFieldnames(layout(['type', 'to', 'status']))
    const result = callLogPrefill({
      doc: {},
      fieldnames,
      phone: '123',
      user: 'me@x.com',
    })
    expect(applyTo({}, result)).toEqual({ type: 'Outgoing', to: '123' })
    expect(result.missing).toEqual(['caller'])
  })

  it('treats a renamed field like a missing one', () => {
    const fieldnames = layoutFieldnames(layout(['type', 'to', '!caller']))
    const result = callLogPrefill({
      doc: {},
      fieldnames,
      phone: '123',
      user: 'me@x.com',
    })
    expect(result.changes).toEqual({ type: 'Outgoing', to: '123' })
    expect(result.missing).toEqual(['caller'])
  })

  it('does nothing for a layout without any of the call log fields', () => {
    const result = callLogPrefill({
      doc: {},
      fieldnames: layoutFieldnames(layout(['status'])),
      phone: '123',
      user: 'me@x.com',
    })
    expect(result.changes).toEqual({})
    expect(result.missing).toEqual(['to', 'caller'])
  })

  it('does not set the type when the type field was removed, and assumes an outgoing call', () => {
    const fieldnames = layoutFieldnames(layout(['to', 'caller']))
    const result = callLogPrefill({
      doc: {},
      fieldnames,
      phone: '123',
      user: 'me@x.com',
    })
    expect(applyTo({}, result)).toEqual({ to: '123', caller: 'me@x.com' })
  })
})
