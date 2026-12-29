import { expect, it } from 'vitest'
import { decisionReport } from '../engine/decision-log'
import { LEAD } from '../engine/labels'
import type { EventRow, Row, Ticket } from '../engine/store'

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 29, 0, 0, seconds)).toISOString()
const ticket: Ticket = { item: 1, title: '订单', stage: 'build', version: 1, updated: at(0) }
function report(events: EventRow[], extra: Row = {}) {
  return decisionReport({ ...ticket, ...extra }, events, at(60))
}
const review = { op: 'review', step: 'prototype', version: 1, note: '界面布局', artifact: '原型' }
function answer(request: string, choice: string, replyRef: string) {
  return { op: 'answer', version: 1, request, choice, replyRef, verified: true, note: '用户反馈' }
}

it('does not infer decisions or their success from deliveries, ticket age, or a final verdict', () => {
  expect(
    report(
      [
        [at(0), { op: 'build', note: '开发' }],
        [at(1), { op: 'verdict', result: 'FAIL' }],
        [at(2), { op: 'release', completed: true }],
        [at(3), { op: 'verdict', result: 'PASS' }],
      ],
      { stage: 'done', rounds: 2 },
    ),
  ).toEqual({
    decisionLog: [],
    decisionStats: {
      autonomous: 0,
      human: 0,
      waitingSeconds: null,
      rework: 0,
      verified: 0,
      passed: 0,
      avoidable: null,
    },
  })
})

it('distinguishes resubmission of one step from replays of the same answer', () => {
  const revised = answer('first', 'revise', 'msg_a')
  const { decisionLog, decisionStats } = report(
    [
      [at(0), review],
      [at(5), revised],
      [at(6), revised],
      [at(8), { ...review, artifact: '新原型' }],
      [at(9), answer('second', 'approve', 'msg_b')],
    ],
    {
      decisions: [
        { id: 'first', version: 1, step: 'prototype', artifact: '原型', replyRef: 'msg_a', choice: 'revise' },
        {
          id: 'second',
          version: 1,
          step: 'prototype',
          artifact: '新原型',
          replyRef: 'msg_b',
          choice: 'approve',
        },
      ],
    },
  )
  expect(decisionLog.map((e) => e.kind)).toEqual(['request', 'human', 'request', 'human'])
  expect(decisionLog.map((e) => e.at)).toEqual([at(0), at(5), at(8), at(9)])
  expect(decisionLog.some((e) => e.outcome === 'pending')).toBe(false)
  expect(decisionStats).toMatchObject({ human: 2, autonomous: 0, waitingSeconds: 6, verified: 0 })
})

it('keeps the lead as the decision maker and redacts the repair plan', () => {
  const { decisionLog } = report([
    [
      at(0),
      { op: 'ruling', version: 1, owner: '后端工程师', reviewed: true, note: '改用 /home/alice/a 后再测' },
    ],
  ])
  expect(decisionLog).toMatchObject([{ role: LEAD, kind: 'lead', version: 1 }])
  expect(JSON.stringify(decisionLog)).toContain('本地文件')
})

it('keeps hold visible without counting a second human decision or the deferred interval', () => {
  const first: EventRow[] = [
    [at(1), { op: 'repair-review', version: 1, note: '新方向', artifact: '修复方案' }],
    [at(4), answer('repair', 'hold', 'msg_wait')],
  ]
  const held = report(first, { stage: 'decision', approval: { id: 'repair', version: 1, step: 'repair' } })
  expect(held.decisionStats).toMatchObject({ human: 0, waitingSeconds: 3 })
  expect(held.decisionLog[0]).toMatchObject({ outcome: 'pending' })
  expect(held.decisionLog[1].title).toContain('暂缓')
  const done = report([...first, [at(44), answer('repair', 'approve', 'msg_yes')]])
  expect(done.decisionStats).toMatchObject({ human: 1, waitingSeconds: 3 })
  expect(done.decisionLog.some((e) => e.outcome === 'pending')).toBe(false)
})

it('distinguishes live, canceled and mismatched requests, including a measured zero', () => {
  const live = {
    stage: 'decision',
    approval: { id: 'current', step: 'prototype', version: 1, artifact: '原型' },
  }
  const open: EventRow[] = [[at(60), review]]
  expect(report(open, live).decisionStats.waitingSeconds).toBe(0)
  expect(
    report(open, { ...live, approval: { ...live.approval, artifact: '其他' } }).decisionStats.waitingSeconds,
  ).toBeNull()
  const canceled = report(
    [
      [at(1), review],
      [at(21), { op: 'cancel', wholeTask: true }],
      [at(22), answer('late', 'approve', 'msg_stale')],
    ],
    { stage: 'canceled' },
  )
  expect(canceled.decisionStats).toMatchObject({ human: 0, waitingSeconds: null })
  expect(canceled.decisionLog[0].outcome).toBeUndefined()
  const stale = report([
    [at(0), review],
    [at(1), { ...answer('other', 'approve', 'msg_x'), version: 2 }],
  ])
  expect(stale.decisionStats.waitingSeconds).toBeNull()
})

it('does not count unverified messages, free-form resumes or out-of-order timestamps as matching waits', () => {
  const rejected = report([
    [at(0), review],
    [at(1), { ...answer('other', 'approve', 'msg_first'), verified: false }],
    [at(2), { op: 'cancel' }],
    [at(3), { op: 'decision', note: '需要确认' }],
    [at(5), { op: 'resume', note: '恢复' }],
  ])
  expect(rejected.decisionStats).toMatchObject({ human: 0, waitingSeconds: null, avoidable: null })
  const skewed = report([
    [at(40), review],
    [at(20), answer('q', 'approve', 'msg_q')],
  ])
  expect(skewed.decisionStats.waitingSeconds).toBeNull()
  expect(skewed.decisionLog.map((e) => e.at)).toEqual([at(20), at(40)])
})

it('uses an explicit user decision and only explicit avoidability markers', () => {
  const resolved: EventRow[] = [
    [at(5), { op: 'decision', avoidable: false, note: '外部操作需核实' }],
    [at(15), { op: 'resume', note: '恢复', userDecision: '仅查询' }],
  ]
  expect(report(resolved).decisionStats).toMatchObject({ human: 1, waitingSeconds: 10, avoidable: 0 })
  const { decisionStats, decisionLog } = report(
    [...resolved, [at(20), { op: 'decision', avoidable: true, note: '方案需确认' }]],
    { stage: 'decision' },
  )
  expect(decisionStats).toMatchObject({ human: 1, waitingSeconds: 50, avoidable: 1 })
  expect(decisionLog.at(-1)?.outcome).toBe('pending')
})

it('shows operations and change approvals without treating automatic scope changes as requests', () => {
  const { decisionLog, decisionStats } = report(
    [
      [at(1), { op: 'ops-review', change: '调整流量', impact: '网关', revision: 'private' }],
      [at(5), answer('deploy', 'cancel', 'msg_ops')],
      [at(6), { op: 'change', note: '新范围', impact: '模块', artifact: '清单', version: 1 }],
      [at(7), answer('delta', 'approve', 'msg_delta')],
      [at(8), { op: 'change', note: '追加低风险内容', risk: 'low', reviewed: true }],
    ],
    {
      decisions: [
        {
          id: 'delta',
          replyRef: 'msg_delta',
          step: 'change',
          version: 1,
          artifact: '清单',
          summary: '新范围',
        },
      ],
    },
  )
  expect(decisionLog.map((e) => e.kind)).toEqual(['request', 'human', 'request', 'human'])
  expect(decisionLog[0]).toMatchObject({ impact: '网关', plan: '调整流量' })
  expect(JSON.stringify(decisionLog)).not.toContain('private')
  expect(decisionStats).toMatchObject({ human: 2, waitingSeconds: 5, verified: 0, rework: 0 })
})

const bot = {
  op: 'resolve-decision',
  event: 'bot-one',
  version: 1,
  role: '后端工程师',
  category: 'technical',
  kind: 'auto',
  reason: '时间范围不完整',
  impact: '汇总与趋势图',
  plan: '补充日期边界',
  evidence: '初步检查',
}
const pass = { op: 'decision-result', decision: 'bot-one', version: 1, outcome: 'pass', evidence: '回归通过' }

it('joins autonomous results only to the referenced decision and never recounts a delegated step', () => {
  const events: EventRow[] = [
    [at(0), bot],
    [at(1), { ...bot, event: 'bot-two', category: 'prototype', step: 'prototype', kind: 'lead', role: LEAD }],
    [at(2), { ...bot, event: 'bot-three' }],
    [at(3), { ...bot, event: 'bot-four' }],
    [at(4), pass],
    [at(5), { ...pass, decision: 'bot-two', outcome: 'rework', evidence: '交互待修改' }],
    [at(6), { ...pass, decision: 'bot-three', outcome: 'fail', evidence: '文案不符' }],
    [at(7), pass],
    [at(8), bot],
    [at(9), { ...pass, decision: 'missing' }],
    [at(10), { ...pass, decision: 'bot-four', version: 2 }],
    [at(11), { ...pass, decision: 'bot-four', evidence: '' }],
    [at(12), { op: 'verdict', result: 'PASS' }],
  ]
  const original = structuredClone(events)
  const { decisionLog, decisionStats } = report(events)
  expect(events).toEqual(original)
  expect(decisionLog.map((e) => e.kind)).toEqual(['auto', 'lead', 'auto', 'auto'])
  expect(decisionLog.map((e) => e.outcome)).toEqual(['pass', 'rework', 'fail', 'pending'])
  expect(decisionLog[0]).toMatchObject({ reason: bot.reason, impact: bot.impact, plan: bot.plan })
  expect(decisionLog[0].evidence).toContain('回归通过')
  expect(decisionStats).toMatchObject({ autonomous: 4, human: 0, verified: 3, passed: 1, rework: 1 })
})

it('logs authority changes separately and redacts free text, links and identifiers', () => {
  const { decisionLog, decisionStats } = report([
    [at(1), { op: 'authority', level: 2, source: 'user', note: 'token: hidden' }],
    [
      at(2),
      {
        ...bot,
        reason: 'https://private.invalid/?hide=yes',
        impact: 'C:/private/docs',
        plan: 'chat_private',
        evidence: 'password: hidden',
      },
    ],
    [at(3), { ...pass, evidence: 'Bearer hidden' }],
    [at(4), { op: 'authority', level: 0, source: 'team', note: '恢复继承' }],
  ])
  expect(decisionLog.map((e) => e.kind)).toEqual(['grant', 'auto', 'grant'])
  expect(decisionLog[0].title).toContain('L2')
  expect(JSON.stringify(decisionLog)).not.toMatch(/hidden|private|bot-one|hide=yes/)
  expect(decisionStats).toMatchObject({ autonomous: 1, human: 0 })
})

it('rejects late replies after cancellation and does not attribute a mismatched request to the active one', () => {
  const { decisionLog, decisionStats } = report([
    [at(1), { ...review, request: 'old' }],
    [at(2), { op: 'cancel', wholeTask: true }],
    [at(3), answer('old', 'approve', 'msg_old')],
    [at(4), { ...review, request: 'live' }],
    [at(5), answer('other', 'approve', 'msg_other')],
    [at(6), answer('live', 'approve', 'msg_live')],
  ])
  expect(decisionLog.map((e) => e.kind)).toEqual(['request', 'request', 'human'])
  expect(decisionStats).toMatchObject({ human: 1, waitingSeconds: 2 })
})

it('keeps a verified answer when its start is missing without making up a duration', () => {
  const { decisionLog, decisionStats } = report([
    [at(2), answer('missing', 'approve', 'msg_one')],
    ['bad timestamp', review],
    [at(5), answer('later', 'approve', 'msg_two')],
  ])
  expect(decisionLog.find((e) => e.kind === 'request')?.at).toBe('')
  expect(decisionStats).toMatchObject({ human: 2, waitingSeconds: null })
})

it('does not reuse arbitrary metadata as a bot identity or verification evidence', () => {
  const { decisionStats } = report([
    [at(1), { ...bot, role: undefined, event: 'unknown' }],
    [at(2), { ...bot, role: { name: '后端工程师' }, event: 'malformed' }],
    [at(3), { ...bot, item: 2, event: 'other' }],
    [at(4), bot],
    [at(5), { ...pass, evidence: { pending: true } }],
  ])
  expect(decisionStats).toMatchObject({ autonomous: 1, passed: 0, verified: 0 })
})
