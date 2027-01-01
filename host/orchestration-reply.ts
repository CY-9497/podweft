// Orca exposes payload as JSON text in --full output and as an object in some adapters.
export interface InboxMessage {
  id: string
  subject?: string
  sequence?: number
  run_id: string
  thread_id?: string | null
  reply_to?: string | null
  type: string
  from_handle: string
  to_handle: string
  payload?: unknown
  delivered_at?: unknown
  read?: number
  body?: string
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function payload(value: unknown) {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as unknown
    } catch {
      return undefined
    }
  }
  return value
}

// Keep the legacy exact marker. A structured notice is valid only for its
// own question. An ordinary progress update must not acquire this meaning.
export function noAnswerNotice(m: InboxMessage, ref: string, bot: string) {
  if (m.type !== 'status' || m.thread_id !== ref || (m.reply_to != null && m.reply_to !== ref)) return false
  if (
    m.body !==
    bot +
      ' ended its turn without answering your question, so do it yourself or tell your owner that ' +
      bot +
      " couldn't take it."
  )
    return false
  if (m.payload == null || m.payload === '') return true
  const data = payload(m.payload)
  return (
    record(data) &&
    data.botRequestNotice === ref &&
    Object.keys(data).every(
      (k) => k === 'botRequestNotice' || (k === 'aboutRequest' && data.aboutRequest === ref),
    )
  )
}

function botAnswer(raw: unknown, question: string) {
  const value = payload(raw)
  if (
    !record(value) ||
    Object.hasOwn(value, 'botRequestNotice') ||
    value.requestId !== question ||
    (value.aboutRequest != null && value.aboutRequest !== question)
  )
    return false
  const answer = value.botAnswer
  return (
    record(answer) &&
    typeof answer.from === 'string' &&
    !!answer.from.trim() &&
    typeof answer.answers === 'string' &&
    !!answer.answers.trim()
  )
}

// A run mailbox can contain multiple conversations. Bind the reply to the ledger's
// original question and both sessions, never just the run, display name or body text.
export function matchesReply(
  m: InboxMessage,
  mail: readonly InboxMessage[],
  run: string,
  question: string,
  from: string,
  to: string,
) {
  if (
    !run ||
    !question ||
    !from ||
    !to ||
    !m.id ||
    m.id === question ||
    m.thread_id !== question ||
    m.run_id !== run ||
    m.from_handle !== 'orca_session_id:' + from ||
    (m.reply_to != null && m.reply_to !== question)
  )
    return false
  const coordinator = 'orca_session_id:' + to
  if (m.type === 'answer' || m.type === 'reply') return m.to_handle === coordinator
  if (
    m.type !== 'status' ||
    (m.to_handle !== 'run:' + run && m.to_handle !== coordinator) ||
    typeof m.body !== 'string' ||
    !m.body.trim() ||
    !botAnswer(m.payload, question)
  )
    return false

  // Inbox is paginated. If the original is still visible, conflicting endpoints
  // override the stored binding. Older hosts omit reply_to and aboutRequest.
  const originals = mail.filter((v) => v.id === question)
  return (
    originals.length === 0 ||
    (originals.length === 1 &&
      originals[0].type === 'question' &&
      originals[0].run_id === run &&
      originals[0].from_handle === coordinator &&
      originals[0].to_handle === m.from_handle)
  )
}
