import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { sandbox, sample, insert } from './fixture'
import { withDb } from '../engine/store'
import { readCards } from '../engine/ledger'
import { unmet } from '../engine/queue-policy'

it.each(['BLOCKED', 'FAIL'])('does not turn a report with a past %s into an all-pass batch', (result) => {
  const p = sandbox()
  const batch = sample(1, {
    stage: 'done',
    candidate: 'ok',
    version: 2,
    assessment: { candidate: 'ok', version: 2, result: 'PASS' },
    phaseIssues: [{ criteria: ['a'], result, version: 1 }],
  })
  insert(p, batch)
  expect(readCards(p, 'detail', 1)).toMatchObject({ verdict: result })
  const parent = { item: 1, title: 'work', stage: 'done', version: 2, phaseIssues: batch.phaseIssues }
  expect(
    unmet(
      { item: 2, title: 'next', stage: 'plan', dependsOn: [1], dependencyVersions: { 1: 2 } },
      new Map([[1, parent]]),
    ),
  ).toEqual([1])
})

it('counts late calls, reopens and untracked direct chats without adopting unrelated conversations', () => {
  const p = sandbox(),
    lead = randomUUID(),
    dev = randomUUID(),
    other = randomUUID(),
    mixed = randomUUID()
  const t = sample(1, { run: 'run_a', coordinatorChat: lead, version: 2, stage: 'done' })
  insert(p, t)
  withDb(
    p.db,
    (db) => {
      for (const [ts, e] of [
        [1000, { op: 'new', criteria: ['first'] }],
        [3000, { op: 'verdict', version: 1, result: 'PASS' }],
        [6000, { op: 'reopen', version: 1, criteria: ['second'] }],
      ] as const)
        db.run(
          'INSERT INTO events VALUES(?,?,?,?)',
          String(ts),
          1,
          new Date(ts).toISOString(),
          JSON.stringify(e),
        )
    },
    'write',
  )
  withDb(
    join(p.cache, 'agent-session-domain.db'),
    (db) => {
      db.db.exec('CREATE TABLE journal_items(session_id,kind,payload_json,message_role,codex_thread_id)')
      const call = (id: string, ts: number) =>
        db.run(
          "INSERT INTO journal_items VALUES(?,'tool-call',?,NULL,NULL)",
          id,
          JSON.stringify({ observedAt: ts, body: { name: 'shell' } }),
        )
      function question(id: string, runId: string) {
        const header = '(question) ',
          subject = '#1 · case · 前端工程师 · demo'
        db.run(
          "INSERT INTO journal_items VALUES(?,'message',?,'user',NULL)",
          id,
          JSON.stringify({
            body: {
              blocks: [{ text: header + subject }],
              from: {
                orchestration: {
                  message: 'mail-notice',
                  mailbox: 'orca_session_id:' + id,
                  messages: [
                    {
                      from: 'orca_session_id:' + lead,
                      runId,
                      messageId: 'msg_ref',
                      content: { subject: [header.length, header.length + subject.length] },
                    },
                  ],
                },
              },
            },
          }),
        )
      }
      question(dev, t.run)
      question(other, 'run_b')
      question(mixed, t.run)
      question(mixed, 'run_b')
      for (const id of [dev, other, mixed]) call(id, 2100)
      db.run(
        "INSERT INTO journal_items VALUES(?,'turn',?,NULL,NULL)",
        lead,
        JSON.stringify({ body: { startedAt: 5000, completedAt: 8000 } }),
      )
      call(lead, 1500)
      call(lead, 5300)
      call(lead, 7700)
    },
    'create',
  )
  const detail = readCards(p, 'detail', 1)
  expect(detail).toMatchObject({
    directChats: 1,
    phaseActivity: [
      { version: 1, label: 'first', calls: { 研发总负责人: 1, 前端工程师: 1 } },
      { version: 2, label: 'second', calls: { 研发总负责人: 2 } },
    ],
  })
  expect(JSON.stringify(detail)).not.toContain(other)
  expect(JSON.stringify(detail)).not.toContain(mixed)
})
