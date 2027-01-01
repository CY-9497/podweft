import { it, expect } from 'vitest'
import { matchesReply, type InboxMessage } from '../host/orchestration-reply'

const run = 'run_01',
  ref = 'msg_question',
  lead = 'lead',
  worker = 'editor'
const question = {
  id: ref,
  type: 'question',
  thread_id: null,
  run_id: run,
  from_handle: 'orca_session_id:' + lead,
  to_handle: 'orca_session_id:' + worker,
}
const payload = {
  requestId: ref,
  aboutRequest: ref,
  botAnswer: { from: '选题策划', answers: 'your question', next: 'Finish the job with this answer.' },
}
const reply = {
  id: 'msg_done',
  type: 'status',
  thread_id: ref,
  reply_to: ref,
  run_id: run,
  from_handle: question.to_handle,
  to_handle: 'run:' + run,
  delivered_at: 3,
  read: 1,
  body: '选题卡已交付',
  payload,
}
function accepted(patch: Partial<InboxMessage> = {}, originals: InboxMessage[] = [question]) {
  const message = { ...reply, ...patch }
  return matchesReply(message, [...originals, message], run, ref, worker, lead)
}
it('accepts full Orca Bot replies without inferring an answer from the body or localized hints', () => {
  expect(accepted()).toBe(true)
  expect(accepted({ payload: JSON.stringify(payload) })).toBe(true)
  expect(
    accepted(
      { reply_to: undefined, payload: JSON.stringify({ requestId: ref, botAnswer: payload.botAnswer }) },
      [],
    ),
  ).toBe(true)
  expect(accepted({ to_handle: question.from_handle })).toBe(true)
  for (const type of ['answer', 'reply']) {
    expect(accepted({ type, payload: null, to_handle: question.from_handle })).toBe(true)
    expect(accepted({ type, payload: null })).toBe(false)
  }
})
it('rejects cross-chat, cross-run, unrelated, malformed and ordinary status records', () => {
  for (const patch of [
    { id: ref },
    { thread_id: null },
    { thread_id: 'other' },
    { reply_to: 'other' },
    { from_handle: 'orca_session_id:other' },
    { run_id: 'other' },
    { to_handle: 'run:other' },
    { to_handle: 'orca_session_id:other' },
    { type: 'question' },
    { body: '  ' },
  ]) {
    expect(accepted(patch)).toBe(false)
  }
  for (const value of [
    undefined,
    null,
    'not-json',
    'null',
    '[]',
    {},
    { requestId: ref },
    { ...payload, requestId: 'other' },
    { ...payload, aboutRequest: 'other' },
    { ...payload, botAnswer: {} },
    { ...payload, botAnswer: true },
    { ...payload, botAnswer: { from: ' ', answers: 'ok' } },
  ]) {
    expect(accepted({ payload: value })).toBe(false)
  }
  for (const patch of [
    { run_id: 'other' },
    { type: 'handoff' },
    { from_handle: 'orca_session_id:other' },
    { to_handle: 'orca_session_id:other' },
  ]) {
    expect(accepted({}, [{ ...question, ...patch }])).toBe(false)
  }
  expect(accepted({}, [question, question])).toBe(false)
})
