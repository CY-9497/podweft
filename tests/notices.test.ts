import { join } from 'node:path'
import { it, expect, vi } from 'vitest'
import { sample, sandbox, insert } from './fixture'
import { withDb } from '../engine/store'
import { readCards } from '../engine/ledger'
import { status } from '../scheduler/actions'
import { run } from '../scheduler/actions'
import * as coord from '../scheduler/coord'
import { Path } from '../scheduler/runtime'
import { prepareNotice, deliverNotice, inspectNotification } from '../scheduler/notices'
import { receipt } from '../scheduler/turn_cleanup'
import { health, decision } from '../engine/health'

const qa = '测试工程师'
function fake(restart = false) {
  const p = sandbox()
  const t = sample(8, {
    title: 'test',
    stage: 'test',
    criteria: ['one'],
    run: 'r1',
    coordinatorChat: 'lead1',
    chats: { [qa]: 'qa1' },
    candidate: 'same',
    jobs: {
      qa: {
        role: qa,
        ref: 'msg_target',
        chat: 'qa1',
        ...(restart
          ? { restartReady: true, restartResult: { ref: 'msg_ops', pid: 11, state: 'ready' } }
          : {
              receipt: {
                results: { A: { status: 'PASS', actual: 'not for forwarding' }, B: { status: 'BLOCKED' } },
              },
            }),
      },
    },
  })
  const kind = restart ? 'restart' : 'results'
  const ref = restart ? 'msg_ops' : 'msg_target'
  prepareNotice(t, 'qa', kind, ref)
  insert(p, t)
  const deliver = (send: (...args: string[]) => { messageId?: string }) =>
    deliverNotice(p.db, 8, 'qa', ref, kind, restart ? 'lead1' : 'qa1', send)
  return { p, t, deliver }
}
it('routes a staged receipt to the original question once, even after a duplicate or concurrent submit', () => {
  const { p, t, deliver } = fake()
  expect(readCards(p, 'run', 8)).toMatchObject({ health: [{ role: qa, code: 'pending' }] })
  const send = vi.fn((...args: string[]) => {
    expect(deliver(send).state).toBe('unknown')
    return { messageId: 'msg_ack' }
  })
  expect(deliver(send)).toMatchObject({ state: 'notified' })
  expect(deliver(send)).toMatchObject({ state: 'notified' })
  expect(send).toHaveBeenCalledTimes(1)
  const command = send.mock.calls[0]
  expect(command.slice(0, 6)).toEqual(['orchestration', 'reply', '--id', 'msg_target', '--run', 'r1'])
  expect(command.join(' ')).not.toMatch(/not for forwarding|Home|--chat/)
  expect(command.join(' ')).toContain('BLOCKED 1')
  const current = withDb(p.db, (db) => db.tickets()[0])
  expect(current.rev).toBe(t.rev)
  expect(readCards(p, 'detail', 8)).toMatchObject({ health: [{ role: qa, code: 'notified' }] })
  expect(status(current)).toMatchObject({
    decision: { action: 'review', job: 'qa', summary: { passed: 1, blocked: 1, failed: 0 } },
  })
})
it('exposes a pending original-chat recovery action without exposing message text', () => {
  const { p } = fake()
  const card = readCards(p, 'run', 8)
  expect(card).toMatchObject({
    pendingNotice: { action: 'resume-notice', job: 'qa', role: '测试工程师' },
  })
  expect(JSON.stringify(card)).not.toContain('not for forwarding')
  expect(card).not.toHaveProperty('notice')
  expect(card).not.toHaveProperty('body')
})
it('offers recovery only on an active native item and restores it on resume', () => {
  const { p, t } = fake()
  withDb(
    p.db,
    (db) => {
      db.run("INSERT INTO config VALUES ('bot','lead')")
      db.run(
        'INSERT INTO native VALUES(8,?,1)',
        JSON.stringify({ status: 'in-progress', title: t.title, chat: 'lead1' }),
      )
    },
    'write',
  )
  const file = join(p.cache, 'bot-items.sqlite')
  withDb(
    file,
    (db) =>
      db.db.exec(
        "CREATE TABLE items(owner_bot_id,number,status,version,updated_at);INSERT INTO items VALUES('lead',8,'working',2,1798416000000)",
      ),
    'create',
  )
  for (const status of ['paused', 'needs_you', 'waiting', 'planned', 'done', 'canceled']) {
    withDb(file, (db) => db.run('UPDATE items SET status=?,version=version+1', status), 'write')
    for (const view of ['run', 'detail'] as const) {
      const result = readCards(p, view, 8)
      expect(result, status).not.toHaveProperty('pendingNotice')
      expect(JSON.stringify(result)).not.toContain('"code":"pending"')
    }
  }
  withDb(file, (db) => db.run("UPDATE items SET status='in_progress', version=version+1"), 'write')
  expect(readCards(p, 'run', 8)).toMatchObject({ pendingNotice: { role: qa } })
  expect(status(t)).toMatchObject({ pendingNotice: { job: 'qa', ref: 'msg_target', role: qa } })
  expect(JSON.stringify(readCards(p, 'run', 8))).not.toContain('msg_target')
})

it('never replays an uncertain delivery or an old result after a change of chat', () => {
  const { deliver, p } = fake()
  const send = vi.fn(() => {
    throw Error('timeout')
  })
  expect(deliver(send).state).toBe('unknown')
  expect(deliver(send).state).toBe('unknown')
  expect(send).toHaveBeenCalledTimes(1)
  expect(readCards(p, 'run', 8)).toMatchObject({ health: [{ code: 'unknown' }] })
  for (const key of [
    'coordinatorChat',
    'candidate',
    'run',
    'jobs.qa.ref',
    'jobs.qa.chat',
    'chats.测试工程师',
    'version',
    'stage',
  ]) {
    const changed = fake()
    withDb(
      changed.p.db,
      (db) => db.run("UPDATE tickets SET data=json_set(data, ?, 'other')", '$.' + key),
      'write',
    )
    expect(changed.deliver(send).state).toBe('stale')
    expect(readCards(changed.p, 'run', 8)).not.toHaveProperty('pendingNotice')
  }
  expect(send).toHaveBeenCalledTimes(1)
})
it('wakes only the paused original tester after the matching restart, never a new job', () => {
  const { deliver, p } = fake(true)
  const send = vi.fn((...args: string[]) => ({ messageId: 'msg_continue' }))
  expect(deliverNotice(p.db, 8, 'qa', 'msg_ops', 'restart', 'lead2', send).state).toBe('stale')
  expect(deliver(send).state).toBe('notified')
  expect(deliver(send).state).toBe('notified')
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0].join(' ')).toContain('--chat qa1')
  expect(send.mock.calls[0].join(' ')).not.toContain('--chat new')
  expect(readCards(p, 'run', 8)).toMatchObject({ health: [{ code: 'notified' }] })
})
it('keeps terminal and paused cards quiet and never infers acceptance from an old receipt', () => {
  const { p, deliver } = fake()
  withDb(
    p.db,
    (db) =>
      db.run(
        'INSERT INTO native VALUES(?,?,1)',
        8,
        JSON.stringify({ title: 'test', chat: 'lead1', status: 'paused' }),
      ),
    'write',
  )
  const send = vi.fn(() => ({ messageId: 'msg_ack' }))
  expect(deliver(send).state).toBe('stale')
  expect(send).not.toHaveBeenCalled()
})
it('recovers only a pending notification from the authenticated original sender after interruption', () => {
  const { p } = fake(true)
  const card = { number: 8, title: 'test', chat: { id: 'lead1' }, status: 'in-progress', version: 1 }
  const send = vi.spyOn(coord, 'cli').mockReturnValue({ messageId: 'msg_continue' })
  const me = vi.spyOn(coord, 'identity').mockReturnValue([{ id: 'lead2', home: false }, new Set(['lead2'])])
  vi.spyOn(coord, 'manager_item').mockReturnValue(card)
  vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
  const resume = () =>
    run({ action: 'act', arg: '8' }, { action: 'resume-notice', job: 'qa', ref: 'msg_ops' }, () => {
      throw Error('must not execute another operation')
    })
  try {
    expect(() => resume()).toThrow(/原会话/)
    me.mockReturnValue([{ id: 'lead1', home: false }, new Set(['lead1'])])
    expect(resume().continuation.state).toBe('notified')
    expect(() => resume()).toThrow(/未发送/)
    expect(send).toHaveBeenCalledOnce()
  } finally {
    vi.restoreAllMocks()
  }
})
it('answers the verified continuation after a restart and keeps the original QA job reference', () => {
  const { p, deliver } = fake(true)
  deliver(() => ({ messageId: 'msg_continue' }))
  withDb(
    p.db,
    (db) => {
      const t = db.tickets()[0]
      t.jobs!.qa.receipt = { results: { a: { status: 'PASS' } } }
      prepareNotice(t, 'qa', 'results', 'msg_target')
      expect(t.jobs!.qa.ref).toBe('msg_target')
      db.run('UPDATE tickets SET data=? WHERE id=8', JSON.stringify(t))
    },
    'write',
  )
  const reply = vi.fn((...args: string[]) => ({ messageId: 'msg_answer' }))
  expect(deliverNotice(p.db, 8, 'qa', 'msg_target', 'results', 'qa1', reply).state).toBe('notified')
  expect(reply.mock.calls[0].slice(0, 4)).toEqual(['orchestration', 'reply', '--id', 'msg_continue'])
})
it('promotes ambiguous replies to delivered only on exact thread, run, sender and recipient evidence', () => {
  const { p, deliver } = fake()
  let body = ''
  deliver((...args) => {
    body = args.at(-1)!
    throw Error('lost response')
  })
  const ack = {
    run_id: 'r1',
    id: 'msg_answer',
    thread_id: 'msg_target',
    type: 'answer',
    from_handle: 'orca_session_id:qa1',
    to_handle: 'orca_session_id:lead1',
    delivered_at: 30,
    body,
  }
  const messages = [
    { ...ack, body: '重启前检查就绪' },
    { ...ack, run_id: 'other' },
    { ...ack, to_handle: 'orca_session_id:lead2' },
    { ...ack, thread_id: 'other' },
    { ...ack, delivered_at: null },
    { ...ack, type: 'status' },
  ]
  expect(inspectNotification(p.db, 8, 'qa', messages)).toBe(false)
  expect(inspectNotification(p.db, 8, 'qa', [ack])).toBe(true)
  expect(readCards(p, 'run', 8)).toMatchObject({ health: [{ code: 'delivered' }] })
  expect(
    deliver(() => {
      throw Error('should not send')
    }),
  ).toMatchObject({ state: 'delivered' })
})
it('does not reawaken a tester on a user-paused native item, even if the mirror is still active', () => {
  const { p } = fake(true)
  const send = vi.fn(() => ({ messageId: 'msg_new' }))
  const check = () => ({ number: 8, title: 'test', chat: { id: 'lead1' }, status: 'paused', version: 2 })
  expect(deliverNotice(p.db, 8, 'qa', 'msg_ops', 'restart', 'lead1', send, check).state).toBe('stale')
  expect(send).not.toHaveBeenCalled()
})
it('keeps report-only shortcuts, blocked states and waiting restart handoffs distinct', () => {
  const item = fake().t
  item.mode = 'report'
  expect(decision(item)?.action).toBe('report')
  expect(
    health({ stage: 'blocked', lastStep: { role: '测试工程师', completed: true } }).map((h) => h.code),
  ).toContain('blocked')
  for (const bag of ['slotWait', 'checkStop', 'handoffs']) {
    const t = fake(true).t
    delete t.jobs!.qa.notice
    delete t.jobs!.qa.restartResult
    t[bag] = { ops: { restartFor: 'qa' } }
    expect(health(t).map((h) => h.code)).not.toContain('restart')
  }
})
it('can identify the host no-answer marker after progress, but never if a real answer exists', () => {
  const { t } = fake()
  const question = {
    id: 'msg_target',
    run_id: t.run,
    sequence: 1,
    type: 'question',
    from_handle: 'orca_session_id:lead1',
    to_handle: 'orca_session_id:qa1',
  }
  const reply = {
    run_id: t.run,
    sequence: 2,
    thread_id: question.id,
    from_handle: question.to_handle,
    to_handle: question.from_handle,
    delivered_at: 2,
  }
  const messages = [
    question,
    { ...reply, id: 'progress', type: 'status', body: 'still working' },
    {
      ...reply,
      id: 'end',
      sequence: 3,
      type: 'status',
      body:
        qa +
        ' ended its turn without answering your question, so do it yourself or tell your owner that ' +
        qa +
        " couldn't take it.",
    },
  ]
  expect(receipt(t, t.jobs!.qa, messages)).toBe('end')
  const marked = {
    ...messages[2],
    to_handle: 'run:' + t.run,
    payload: JSON.stringify({ botRequestNotice: question.id }),
  }
  expect(receipt(t, t.jobs!.qa, [question, marked])).toBe('end')
  for (const payload of [
    { botRequestNotice: 'wrong' },
    { botRequestNotice: question.id, botAnswer: {} },
    '{}',
    'bad',
  ]) {
    expect(receipt(t, t.jobs!.qa, [question, { ...marked, payload }])).toBeNull()
  }
  expect(
    receipt(t, t.jobs!.qa, [
      question,
      marked,
      {
        ...reply,
        type: 'status',
        id: 'answer',
        sequence: 4,
        payload: { requestId: question.id, botAnswer: { from: qa, answers: 'your question' } },
      },
    ]),
  ).toBeNull()
  expect(
    receipt(t, t.jobs!.qa, [...messages, { ...reply, id: 'real', type: 'answer', sequence: 4 }]),
  ).toBeNull()
})

it('recognizes a structured Run answer after an uncertain send without replaying a test notification', () => {
  const { p, deliver } = fake()
  let body = ''
  const send = vi.fn((...args: string[]) => {
    body = args.at(-1)!
    throw Error('timeout')
  })
  expect(deliver(send).state).toBe('unknown')
  const reply = {
    id: 'msg_result',
    type: 'status',
    run_id: 'r1',
    thread_id: 'msg_target',
    reply_to: 'msg_target',
    from_handle: 'orca_session_id:qa1',
    to_handle: 'run:r1',
    body,
    delivered_at: 30,
    payload: {
      requestId: 'msg_target',
      aboutRequest: 'msg_target',
      botAnswer: { from: qa, answers: 'your question' },
    },
  }
  for (const invalid of [
    { payload: null },
    { body: 'ordinary progress' },
    { to_handle: 'run:other' },
    { reply_to: 'msg_other' },
  ]) {
    expect(inspectNotification(p.db, 8, 'qa', [{ ...reply, ...invalid }])).toBe(false)
  }
  expect(inspectNotification(p.db, 8, 'qa', [reply])).toBe(true)
  expect(deliver(send).state).toBe('delivered')
  expect(send).toHaveBeenCalledTimes(1)
})
