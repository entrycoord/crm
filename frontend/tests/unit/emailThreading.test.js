import { describe, it, expect } from 'vitest'
import {
  SUBJECT_CHOICE,
  buildReplyRecipients,
  continuesThread,
  defaultSubjectChoice,
  parseAddressList,
  replyAddressesOf,
  resolveSubjectChoice,
  stripReplyPrefix,
  subjectChoices,
  subjectOf,
} from '@/utils/emailThreading'

describe('parseAddressList', () => {
  it('splits plain and named addresses', () => {
    expect(parseAddressList('a@x.com, B Name <b@x.com>')).toEqual([
      { name: '', email: 'a@x.com' },
      { name: 'B Name', email: 'b@x.com' },
    ])
  })

  it('keeps a display name that contains a comma in one piece', () => {
    expect(parseAddressList('"Doe, John" <j@x.com>, k@x.com')).toEqual([
      { name: 'Doe, John', email: 'j@x.com' },
      { name: '', email: 'k@x.com' },
    ])
  })

  it('turns a group into its member addresses without the label', () => {
    expect(
      parseAddressList('Team: a@x.com, "B, C" <b@x.com>;, d@x.com').map(
        (a) => a.email,
      ),
    ).toEqual(['a@x.com', 'b@x.com', 'd@x.com'])
  })

  it('leaves out entries that are not addresses and tolerates empty input', () => {
    expect(parseAddressList('not an address, a@x.com,,')).toEqual([
      { name: '', email: 'a@x.com' },
    ])
    expect(parseAddressList('')).toEqual([])
    expect(parseAddressList(null)).toEqual([])
    expect(parseAddressList(undefined)).toEqual([])
  })
})

describe('buildReplyRecipients', () => {
  const email = {
    sender: 'cust@x.com',
    recipients: 'me@mine.com, "Team, Sales" <sales@mine.com>',
    cc: 'boss@mine.com, me@mine.com',
    bcc: '',
  }
  const own = ['me@mine.com']

  it('replies to the sender only', () => {
    expect(buildReplyRecipients({ ...email, ownAddresses: own })).toEqual({
      to: ['cust@x.com'],
      cc: [],
      bcc: [],
    })
  })

  it('reply all keeps the original To and Cc structure and drops our own address', () => {
    expect(
      buildReplyRecipients({ ...email, replyAll: true, ownAddresses: own }),
    ).toEqual({
      to: ['cust@x.com', 'sales@mine.com'],
      cc: ['boss@mine.com'],
      bcc: [],
    })
  })

  it('reply all also drops a shared mailbox that is not linked to the user', () => {
    const accountAddresses = ['Sales@Mine.com']
    const result = buildReplyRecipients({
      ...email,
      replyAll: true,
      ownAddresses: [...own, ...accountAddresses],
    })
    expect(result.to).toEqual(['cust@x.com'])
    expect(result.cc).toEqual(['boss@mine.com'])
  })

  it('answers the recipients when the email was sent by us', () => {
    const sent = { ...email, sender: 'me@mine.com', recipients: 'cust@x.com' }
    expect(buildReplyRecipients({ ...sent, ownAddresses: own }).to).toEqual([
      'cust@x.com',
    ])
    expect(
      buildReplyRecipients({ ...sent, replyAll: true, ownAddresses: own }).to,
    ).toEqual(['cust@x.com'])
  })

  it('does not list a person twice across To and Cc', () => {
    const result = buildReplyRecipients({
      sender: 'a@x.com',
      recipients: 'b@x.com',
      cc: 'B@x.com, c@x.com',
      replyAll: true,
    })
    expect(result.to).toEqual(['a@x.com', 'b@x.com'])
    expect(result.cc).toEqual(['c@x.com'])
  })

  it('falls back to the sender when nobody else is left', () => {
    expect(
      buildReplyRecipients({
        sender: 'me@mine.com',
        recipients: '',
        replyAll: true,
        ownAddresses: own,
      }).to,
    ).toEqual(['me@mine.com'])
  })

  it('collects every address for the From picker', () => {
    expect(replyAddressesOf(email)).toContain('sales@mine.com')
  })
})

describe('subject choices', () => {
  const thread = { name: 'COM-1', subject: 'RE: Offer' }
  const template = 'Our offer'
  const base = { defaultSubject: 'Lead (#1)' }

  it('strips reply prefixes', () => {
    expect(stripReplyPrefix('Re: RE: AW: Offer')).toBe('Offer')
    expect(stripReplyPrefix('Offer')).toBe('Offer')
    expect(stripReplyPrefix(undefined)).toBe('')
  })

  it('offers Re, Re + template and template for a thread with a template', () => {
    const ctx = { ...base, thread, templateSubject: template }
    expect(subjectChoices(ctx)).toEqual([
      { value: 'reply', subject: 'Re: Offer' },
      { value: 'reply_template', subject: 'Re: Offer - Our offer' },
      { value: 'template_new', subject: 'Our offer' },
    ])
    expect(defaultSubjectChoice(ctx)).toBe(SUBJECT_CHOICE.REPLY)
  })

  it('applying a template does not change the subject of a thread', () => {
    const without = { ...base, thread, templateSubject: '' }
    const withTemplate = { ...base, thread, templateSubject: template }
    expect(subjectOf(resolveSubjectChoice(null, without), without)).toBe(
      'Re: Offer',
    )
    expect(
      subjectOf(resolveSubjectChoice(null, withTemplate), withTemplate),
    ).toBe('Re: Offer')
  })

  it('defaults to the template as a new thread when there is no thread', () => {
    const ctx = { ...base, thread: null, templateSubject: template }
    expect(subjectChoices(ctx).map((c) => c.value)).toEqual([
      'default',
      'template_new',
    ])
    expect(resolveSubjectChoice(null, ctx)).toBe('template_new')
    expect(resolveSubjectChoice(null, { ...ctx, templateSubject: '' })).toBe(
      'default',
    )
  })

  it('falls back when the picked template choice disappears, and keeps custom', () => {
    const ctx = { ...base, thread, templateSubject: '' }
    expect(resolveSubjectChoice('reply_template', ctx)).toBe('reply')
    expect(resolveSubjectChoice('custom', ctx)).toBe('custom')
    expect(subjectOf('custom', { ...ctx, customSubject: 'Free text' })).toBe(
      'Free text',
    )
  })

  it('continues the thread except for a template as new thread or a custom new thread', () => {
    expect(continuesThread('reply', { thread, newThread: false })).toBe(true)
    expect(continuesThread('reply_template', { thread })).toBe(true)
    expect(continuesThread('template_new', { thread })).toBe(false)
    expect(continuesThread('custom', { thread, newThread: false })).toBe(true)
    expect(continuesThread('custom', { thread, newThread: true })).toBe(false)
    expect(continuesThread('reply', { thread: null })).toBe(false)
  })
})
