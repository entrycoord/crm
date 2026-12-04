// Pure helpers of the email composer: address lists, reply recipients and the subject choices
// that decide whether a message continues a thread. Tested in tests/unit/emailThreading.test.js.

const EMAIL = /^[^\s<>()@,;:"]+@[^\s<>()@,;:"]+$/
const REPLY_PREFIX = /^\s*((re|aw|sv|vs)\s*:\s*)+/i

export const SUBJECT_CHOICE = {
  DEFAULT: 'default',
  REPLY: 'reply',
  REPLY_TEMPLATE: 'reply_template',
  TEMPLATE_NEW: 'template_new',
  CUSTOM: 'custom',
}

// Splits at the commas and semicolons that are not inside "quotes", <angle brackets> or (comments),
// so `"Doe, John" <j@x.com>` stays one address.
function splitTopLevel(text) {
  const parts = []
  let current = ''
  let quoted = false
  let angle = 0
  let comment = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted && char === '\\') {
      current += char + (text[++i] ?? '')
      continue
    }
    if (char === '"' && !comment) quoted = !quoted
    else if (!quoted && char === '(') comment++
    else if (!quoted && char === ')' && comment) comment--
    else if (!quoted && !comment && char === '<') angle++
    else if (!quoted && !comment && char === '>' && angle) angle--
    else if (!quoted && !comment && !angle && (char === ',' || char === ';')) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

// An RFC 5322 group `Team: a@x.com, b@x.com;` has its members split out and the label dropped.
function dropGroupLabel(part) {
  let quoted = false
  for (let i = 0; i < part.length; i++) {
    const char = part[i]
    if (char === '"') quoted = !quoted
    else if (!quoted && (char === '<' || char === '@')) return part
    else if (!quoted && char === ':') return part.slice(i + 1)
  }
  return part
}

/**
 * "A <a@x.com>, \"Doe, John\" <j@x.com>, Team: b@x.com, c@x.com;" -> [{ name, email }, ...]
 * Anything that is not a valid address is left out, so one bad entry cannot break a reply.
 */
export function parseAddressList(text) {
  if (!text || typeof text !== 'string') return []
  const addresses = []
  for (const raw of splitTopLevel(text)) {
    const part = dropGroupLabel(raw).trim()
    if (!part) continue
    const angled = part.match(/<([^<>]*)>\s*$/)
    const email = (angled ? angled[1] : part).trim()
    if (!EMAIL.test(email)) continue
    const name = angled
      ? part
          .slice(0, angled.index)
          .trim()
          .replace(/^"|"$/g, '')
          .replace(/\\(.)/g, '$1')
      : ''
    addresses.push({ name, email })
  }
  return addresses
}

function uniqueEmails(addresses, exclude = new Set()) {
  const seen = new Set(exclude)
  const emails = []
  for (const { email } of addresses) {
    const key = email.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    emails.push(email)
  }
  return emails
}

/**
 * Recipients for answering an email.
 * Reply: the sender, or the original recipients when the sender is one of our own addresses.
 * Reply all: sender and original To stay in To, original Cc stays in Cc, our own addresses drop out.
 */
export function buildReplyRecipients({
  sender,
  recipients,
  cc,
  bcc,
  replyAll = false,
  ownAddresses = [],
}) {
  const own = new Set(ownAddresses.filter(Boolean).map((a) => a.toLowerCase()))
  const foreign = (list) =>
    list.filter(({ email }) => !own.has(email.toLowerCase()))
  const senders = parseAddressList(sender)
  const to = parseAddressList(recipients)
  const copied = parseAddressList(cc)
  const blind = parseAddressList(bcc)

  if (!replyAll) {
    const answered = foreign(senders).length ? senders : foreign(to)
    return {
      to: uniqueEmails(answered.length ? answered : senders),
      cc: [],
      bcc: [],
    }
  }

  let toEmails = uniqueEmails([...foreign(senders), ...foreign(to)])
  // Our own email without anyone else to answer: send it to the sender again rather than to nobody
  if (!toEmails.length) toEmails = uniqueEmails([...senders, ...to])
  const taken = new Set(toEmails.map((e) => e.toLowerCase()))
  const ccEmails = uniqueEmails(foreign(copied), taken)
  ccEmails.forEach((e) => taken.add(e.toLowerCase()))
  return {
    to: toEmails,
    cc: ccEmails,
    bcc: uniqueEmails(foreign(blind), taken),
  }
}

// All addresses an email went through; the composer picks the matching account as From.
export function replyAddressesOf(email) {
  return [email.sender, email.recipients, email.cc, email.bcc].flatMap((list) =>
    parseAddressList(list).map(({ email }) => email),
  )
}

export function stripReplyPrefix(subject) {
  return (subject || '').replace(REPLY_PREFIX, '').trim()
}

/** Subject choices the picker offers; the custom one is added by the picker itself. */
export function subjectChoices({ thread, templateSubject, defaultSubject }) {
  const original = thread ? stripReplyPrefix(thread.subject) : ''
  const choices = []
  if (thread) {
    choices.push({
      value: SUBJECT_CHOICE.REPLY,
      subject: `Re: ${original}`,
    })
    if (templateSubject) {
      choices.push({
        value: SUBJECT_CHOICE.REPLY_TEMPLATE,
        subject: `Re: ${original} - ${templateSubject}`,
      })
    }
  } else {
    choices.push({ value: SUBJECT_CHOICE.DEFAULT, subject: defaultSubject })
  }
  if (templateSubject) {
    choices.push({
      value: SUBJECT_CHOICE.TEMPLATE_NEW,
      subject: templateSubject,
    })
  }
  return choices
}

/** The choice used until the user picks one: continue the thread, else the template, else the default. */
export function defaultSubjectChoice({ thread, templateSubject }) {
  if (thread) return SUBJECT_CHOICE.REPLY
  return templateSubject ? SUBJECT_CHOICE.TEMPLATE_NEW : SUBJECT_CHOICE.DEFAULT
}

/** The picked choice if it is still on offer (a template may have gone away), else the default one. */
export function resolveSubjectChoice(picked, context) {
  if (picked === SUBJECT_CHOICE.CUSTOM) return picked
  const offered = subjectChoices(context).map((c) => c.value)
  return picked && offered.includes(picked)
    ? picked
    : defaultSubjectChoice(context)
}

export function subjectOf(choice, context) {
  if (choice === SUBJECT_CHOICE.CUSTOM) return context.customSubject || ''
  return (
    subjectChoices(context).find((c) => c.value === choice)?.subject ??
    context.defaultSubject
  )
}

/** Whether the message answers `thread` (sets In-Reply-To). A template as a new thread never does. */
export function continuesThread(choice, { thread, newThread }) {
  if (!thread) return false
  if (choice === SUBJECT_CHOICE.TEMPLATE_NEW) return false
  if (choice === SUBJECT_CHOICE.CUSTOM) return !newThread
  return true
}
