import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { sandbox, sample, insert } from './fixture'
import { withDb } from '../engine/store'
import { readCards } from '../engine/ledger'
import { finalMetrics, summaryReport } from '../scheduler/summary-report'
import { Path } from '../scheduler/runtime'
import { unmet } from '../engine/queue-policy'

it('keeps coordination, active assignments and unassigned chats distinct', () => {
  const p = sandbox(),
    lead = randomUUID(),
    dev = randomUUID(),
    idle = randomUUID()
  insert(
    p,
    sample(1, {
      coordinatorChat: lead,
      chats: { 前端工程师: dev, 测试工程师: idle },
      jobs: {
        dev: {
          role: '前端工程师',
          chat: dev,
          since: new Date(Date.now() - 10000).toISOString(),
          ref: 'msg_live',
        },
      },
    }),
  )
  expect(readCards(p, 'detail', 1)).toMatchObject({
    attempts: 1,
    replies: 0,
    roles: expect.arrayContaining([
      expect.objectContaining({
        chat: lead,
        coordinator: true,
        coordination: { seconds: null, partial: true },
      }),
      expect.objectContaining({
        chat: dev,
        current: true,
        attempts: 1,
        measured: 0,
        runningSeconds: expect.any(Number),
      }),
      expect.objectContaining({ chat: idle, attempts: 0, current: false, measured: 0 }),
    ]),
  })
})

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

it.each(['前端工程师', 'custom:选题策划'])(
  'counts late calls, reopens and untracked direct chats for %s without adopting unrelated conversations',
  (role) => {
    const p = sandbox(),
      lead = randomUUID(),
      dev = randomUUID(),
      other = randomUUID(),
      mixed = randomUUID()
    const t = sample(1, {
      run: 'run_a',
      coordinatorChat: lead,
      ...(role.startsWith('custom:')
        ? {
            teamScope: {
              team: '内容',
              general: true,
              revision: 1,
              bots: { [role]: { id: 'editor', name: '内容编辑' } },
            },
          }
        : {}),
      version: 3,
      stage: 'done',
      created: new Date(1000).toISOString(),
      updated: new Date(9000).toISOString(),
    })
    insert(p, t)
    withDb(
      p.db,
      (db) => {
        for (const [ts, e] of [
          [1000, { op: 'new', criteria: ['first'], title: '[Demo][A1] Work' }],
          [3000, { op: 'verdict', version: 1, result: 'PASS' }],
          [
            6000,
            {
              op: 'reopen',
              version: 1,
              criteria: ['second'],
              note: 'B 阶段开始',
              phaseQueue: [{ criteria: ['third'] }],
            },
          ],
          [
            6500,
            {
              op: 'release',
              version: 2,
              confirmed: true,
              completed: true,
              results: { A: { status: 'PASS', via: 'source+ui' }, B: { status: 'UNTESTED', via: 'data' } },
            },
          ],
          [7000, { op: 'verdict', version: 2, result: 'PASS' }],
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
            subject = '#1 · case · ' + role + ' · demo'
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
                        messageId: 'msg_' + id,
                        content: { subject: [header.length, header.length + subject.length] },
                      },
                    ],
                  },
                },
              },
              observedAt: 1800,
            }),
          )
        }
        question(dev, t.run)
        question(other, 'run_b')
        question(mixed, t.run)
        question(mixed, 'run_b')
        for (const [at, runId] of [
          [1950, t.run],
          [3800, t.run],
          [4900, 'wrong'],
        ] as const) {
          const payload = JSON.stringify({ requestId: 'msg_' + dev, botAnswer: { from: '前端工程师' } })
          db.run(
            "INSERT INTO journal_items VALUES(?,'message',?,'user',NULL)",
            lead,
            JSON.stringify({
              observedAt: at,
              body: {
                blocks: [{ text: payload }],
                from: {
                  orchestration: {
                    message: 'mail-notice',
                    mailbox: 'run:' + runId,
                    messages: [
                      { runId, from: 'orca_session_id:' + dev, content: { payload: [0, payload.length] } },
                    ],
                  },
                },
              },
            }),
          )
        }
        for (const id of [dev, other, mixed]) call(id, 2100)
        db.run(
          "INSERT INTO journal_items VALUES(?,'turn',?,NULL,NULL)",
          lead,
          JSON.stringify({ body: { startedAt: 5000, completedAt: 8000 } }),
        )
        call(lead, 1500)
        call(lead, 5300)
        call(lead, 7700)
        db.run("UPDATE journal_items SET codex_thread_id='shared' WHERE session_id=?", lead)
        db.run("UPDATE journal_items SET codex_thread_id='dedicated' WHERE session_id=?", dev)
      },
      'create',
    )
    writeFileSync(
      join(p.cache, 'orca-codex-usage.json'),
      JSON.stringify({
        sessions: [
          { sessionId: 'shared', totalTokens: 500 },
          { sessionId: 'dedicated', totalTokens: 200 },
        ],
      }),
    )
    const detail = readCards(p, 'detail', 1)
    expect(JSON.parse(JSON.stringify(detail))).toStrictEqual(detail)
    expect(detail).toMatchObject({
      directChats: 1,
      phaseActivity: [
        { version: 1, label: 'first', calls: { 研发总负责人: 1, [role]: 1 } },
        {
          version: 2,
          label: 'second',
          result: 'PASS',
          checks: { PASS: 1, UNTESTED: 1 },
          channels: ['source', 'ui'],
          calls: { 研发总负责人: 1 },
        },
        { version: 3, label: 'third', calls: { 研发总负责人: 1 } },
      ],
      attempts: 1,
      tokens: 700,
      roles: expect.arrayContaining([
        expect.objectContaining({ role, attempts: 1, direct: true, seconds: 2 }),
      ]),
      phaseGroups: [
        { label: 'A1', attempts: 1, nativeReplies: 1, replies: 0, tokens: 200, partial: true },
        {
          label: 'B',
          attempts: 0,
          timing: { seconds: 3 },
          wallSeconds: 4,
          otherSeconds: 1,
          tokens: null,
          partial: true,
        },
      ],
    })
    expect(JSON.stringify(detail)).not.toContain(other)
    expect(JSON.stringify(detail)).not.toContain(mixed)
    const all = summaryReport(Path(p.base), 1)
    expect(all).toMatchObject({
      totals: { attempts: 1, directCount: 1, nativeReplies: 1, calls: 4, tokens: 700 },
      stages: [
        { label: 'A1', tokens: 200 },
        { label: 'B', tokens: null },
      ],
    })
    const report = summaryReport(Path(p.base), 1, 'B')
    expect(report).toMatchObject({
      scope: 'B',
      totals: {
        activeSeconds: 3,
        wallSeconds: 4,
        otherSeconds: 1,
        calls: 2,
        tokens: null,
        coverage: 0,
        partial: true,
        roles: { 研发总负责人: { calls: 2, tokens: null, coordinationSeconds: 3 } },
      },
      activity: [{ version: 2, channels: ['source', 'ui'], checks: { UNTESTED: 1 } }, { version: 3 }],
    })
    for (const id of [lead, dev, other, mixed]) expect(JSON.stringify(report)).not.toContain(id)
    const final = finalMetrics(Path(p.base), 1, 3)
    expect(final).toMatchObject({
      scope: 'B',
      calls: 2,
      byRole: { 研发总负责人: 2 },
      tokens: null,
      coverage: 0,
      partial: true,
      activity: [{ label: 'second', calls: { 研发总负责人: 1 } }, { label: 'third' }],
    })
    expect(finalMetrics(Path(p.base), 1, 9)).toBeUndefined()
    expect(finalMetrics(Path(p.base), 33, 3)).toBeUndefined()
    expect(() => summaryReport(Path(p.base), 1, 'unknown')).toThrow(/阶段不存在/)
    expect(() => summaryReport(Path(p.base), 33)).toThrow(/未找到原事项/)
  },
)
