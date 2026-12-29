import { it, expect, vi } from 'vitest'
import { sample, sandbox, insert } from './fixture'
import { withDb } from '../engine/store'
import { readCards } from '../engine/ledger'
import { status } from '../scheduler/actions'
import { prepareNotice, deliverNotice, inspectNotification } from '../scheduler/notices'
import { receipt } from '../scheduler/turn_cleanup'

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
it('promotes ambiguous replies to delivered only on exact thread, run, sender and recipient evidence', () => {
  const { p, deliver } = fake()
  deliver(() => {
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
  }
  const messages = [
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
  expect(
    receipt(t, t.jobs!.qa, [...messages, { ...reply, id: 'real', type: 'answer', sequence: 4 }]),
  ).toBeNull()
})
