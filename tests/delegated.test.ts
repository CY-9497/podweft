import { it, expect } from 'vitest'
import { Connection } from '../scheduler/runtime'
import { sandbox, insert, stamp } from './fixture'
import { mutate } from '../scheduler/mutation'
import { fresh } from '../scheduler/task-card'
import { policy } from '../scheduler/review-policy'
import { status } from '../scheduler/actions-status'
import { tickets } from '../scheduler/projects'
import { preset, type Level } from '../engine/authority'
import { LEAD } from '../engine/labels'
import type { LedgerEvent } from '../scheduler/commands'
import { teamAuthority } from '../engine/authority-store'
import { randomUUID } from 'node:crypto'
import { readCards } from '../engine/ledger'

const seed = { item: 1, criteria: ['read'], title: 'orders', project: 'sample' }
const issue = {
  category: 'testing',
  reason: '样本过期',
  impact: '只影响演练数据',
  plan: '重新生成模拟记录',
  risk: 'low',
  reversible: true,
}
const decision = { op: 'resolve-decision', ...issue }
const lead = 'coordinator'
function fixture(level: Level = 2) {
  const p = sandbox()
  const task = fresh(seed, stamp)
  task.coordinatorChat = lead
  task.stage = 'plan'
  task.rev = 1
  task.run = 'run1'
  task.review = policy({ size: 'XL' })
  task.authority = {
    revision: 0,
    team: '研发',
    roles: { [LEAD]: preset(level), 测试工程师: preset(1, '测试工程师') },
  }
  const db = new Connection(p.db)
  function send(x: object, actor = lead) {
    const entry = { item: 1, version: 1, rev: tickets(db)[1].rev, event: randomUUID(), ...x } as LedgerEvent
    try {
      const r = mutate(db, entry, actor)
      db.commit()
      return r
    } catch (e) {
      db.rollback()
      throw e
    }
  }
  return { p, db, task, send, read: () => tickets(db)[1] }
}
it('binds a published policy once at intake and surfaces it in next', () => {
  const p = sandbox()
  teamAuthority(
    p.db,
    {
      version: 1,
      settings: { teams: ['A'], templates: [{ roles: [{ name: LEAD, on: true, authority: preset(1) }] }] },
    },
    { team: 0, version: 1, revision: 0, confirmed: true },
  )
  const db = new Connection(p.db)
  try {
    mutate(db, { ...seed, op: 'new', event: 'create' })
    db.commit()
    expect(status(tickets(db)[1])).toMatchObject({ authority: { level: 1 } })
  } finally {
    db.finish(false)
  }
})
it('accepts delegated smart reviews with evidence only, without inventing human replies', () => {
  const { p, task, send, read, db } = fixture()
  try {
    insert(p, task)
    const review = {
      ...decision,
      step: 'requirements',
      category: 'requirements',
      artifact: 'scope.md',
      event: 'first',
    }
    expect(() => send({ ...review, category: 'testing' })).toThrow()
    expect(() => send({ ...review, artifact: '' })).toThrow()
    expect(() => send({ ...review, step: 'operations' })).toThrow()
    expect(send(review)).toMatchObject({ decisionId: 'first', reviewStep: 'prototype' })
    expect(read().review?.accepted.requirements).toMatchObject({
      request: 'first',
      artifact: 'scope.md',
      by: 'bot',
    })
    expect(read()).not.toHaveProperty('approval')
    expect(read()).not.toHaveProperty('decisions')
    expect(() => send({ ...review, event: 'again' })).toThrow()
    send({ op: 'decision-result', decision: 'first', outcome: 'pass', evidence: '通过' })
    expect(() =>
      send({ op: 'decision-result', decision: 'first', outcome: 'pass', evidence: '通过' }),
    ).toThrow()
    expect(readCards(p, 'run', 1)).toMatchObject({
      decisionStats: { autonomous: 1, verified: 1, human: 0, passed: 1 },
    })
  } finally {
    db.finish(false)
  }
})
it.each([0, 1, 2] as const)('preserves explicit human gates at L%i', (level) => {
  const { p, task, send, read, db } = fixture(level)
  try {
    task.review = policy({ size: 'L', requiredSteps: ['requirements'] })
    insert(p, task)
    expect(() =>
      send({ ...decision, step: 'requirements', artifact: 'doc', category: 'requirements' }),
    ).toThrow()
    expect(send({ op: 'review', step: 'requirements', artifact: 'doc', note: '确认' })).toHaveProperty(
      'approval',
    )
    expect(() => send(decision)).toThrow()
    expect(read().stage).toBe('decision')
  } finally {
    db.finish(false)
  }
})
it('limits specialists to their own live assignment and never delegates protected work', () => {
  const { p, task, send, read, db } = fixture(1)
  try {
    task.jobs.qa = { ref: 'q', chat: 'child', role: '测试工程师', resources: [] }
    task.chats = { 测试工程师: 'child' }
    insert(p, task)
    const posted = { ...decision, job: 'qa', ref: 'q' }
    for (const ev of [
      { ...posted, category: 'technical' },
      { ...posted, ref: 'old' },
      { ...posted, risk: 'normal' },
      { ...posted, reversible: false },
      { ...posted, category: 'operations' },
      { ...posted, role: LEAD },
    ])
      expect(() => send(ev, 'child')).toThrow()
    expect(() => send(posted, 'other')).toThrow()
    expect(send(posted, 'child')).toHaveProperty('decisionId')
    expect(read().rev).toBe(1)
    expect(readCards(p, 'run', 1)).toMatchObject({ decisionLog: [{ kind: 'auto', role: '测试工程师' }] })
  } finally {
    db.finish(false)
  }
})
it('provides one bounded repair extension without weakening acceptance or resetting the count', () => {
  const { p, task, send, read, db } = fixture()
  try {
    task.stage = 'decision'
    task.previous = 'escalate'
    task.rounds = 3
    task.repair = { tester: '测试工程师', failed: ['read'], baseline: 'v1', defects: [] }
    insert(p, task)
    const extend = { ...decision, step: 'repair', category: 'repair', artifact: 'plan.md' }
    send(extend)
    expect(read()).toMatchObject({ stage: 'escalate', rounds: 3, extraRepair: true })
    db.run("UPDATE tickets SET data=json_set(data,'$.stage','decision','$.previous','escalate','$.rounds',4)")
    db.commit()
    expect(() => send(extend)).toThrow()
  } finally {
    db.finish(false)
  }
})

import { vi, afterEach } from 'vitest'
import { run } from '../scheduler/actions'
import * as coord from '../scheduler/coord'
import { execute } from '../scheduler/rd'
import { Path, stdin } from '../scheduler/runtime'
import { dispatch_context } from '../scheduler/dispatch-context'
afterEach(() => vi.restoreAllMocks())
it('directs a real act approve through the delegated path without writing a human prompt', () => {
  const { p, task, read, db } = fixture()
  try {
    insert(p, task)
    vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    vi.spyOn(coord, 'identity').mockReturnValue([{ id: lead, home: false }, new Set([lead])])
    const cli = vi.spyOn(coord, 'cli').mockReturnValue({
      item: {
        number: 1,
        owner: { botId: 'boss' },
        version: 1,
        status: 'in_progress',
        title: task.title,
        chat: { id: lead },
        updatedAt: 1,
      },
    })
    expect(
      run(
        { action: 'act', arg: '1' },
        { action: 'approve', step: 'requirements', artifact: 'scope.md', note: '已比对入口、验收项' },
        execute,
      ),
    ).toMatchObject({ decisionId: expect.any(String), rev: 2 })
    expect(read().review?.accepted.requirements.by).toBe('bot')
    expect(cli.mock.calls.every(([, a, b, c]) => a === 'bot' && b === 'item' && c === 'show')).toBe(true)
  } finally {
    db.finish(false)
  }
})
it('validates a specialist through its own Orca chat and rejects missing or unrelated identities', () => {
  const { p, task, db } = fixture()
  try {
    const role = '测试工程师'
    task.jobs.qa = { ref: 'msg_qa', chat: 'child', role, resources: [] }
    task.chats = { [role]: 'child' }
    insert(p, task)
    expect(dispatch_context(db, 'msg_qa')).toMatchObject({
      authority: { level: 1, scopes: ['testing', 'recovery'] },
    })
    vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    vi.spyOn(stdin, 'read').mockReturnValue(JSON.stringify(issue))
    const chat = { self: true, id: 'other', home: false }
    vi.spyOn(coord, 'cli').mockReturnValue({ bot: role, chats: [chat] })
    vi.spyOn(coord, 'manager_item').mockReturnValue({
      number: 1,
      owner: { botId: 'boss' },
      version: 1,
      status: 'in_progress',
      title: task.title,
      chat: { id: lead },
      updatedAt: 1,
    })
    const act = () => execute({ action: 'resolve-decision', arg: 'msg_qa', orca: null, sandbox: null })
    expect(() => act()).toThrow(/原岗位/)
    chat.id = 'child'
    expect(act()).toMatchObject({ decisionId: expect.any(String), item: 1, rev: 1 })
  } finally {
    db.finish(false)
  }
})
it('does not grant a ticket from a missing user instruction or a replayed reply', () => {
  const { p, task, db, send, read } = fixture(0)
  try {
    insert(p, task)
    const grant = { op: 'authority', level: 2, note: '本单自主', replyRef: 'user_1', verified: true }
    expect(() => send({ ...grant, verified: false })).toThrow()
    expect(() => send(grant, 'other')).toThrow()
    const event = { ...grant, event: 'one-off', rev: 1 }
    send(event)
    expect(send(event)).toEqual({ duplicate: true, item: 1 })
    expect(() => send({ ...event, level: 1 })).toThrow('事件号')
    expect(read().authority?.override).toMatchObject({ level: 2, source: 'user' })
    expect(() => send(grant)).toThrow()
  } finally {
    db.finish(false)
  }
})

it('keeps combined gates explicit and preserves the human reviewer after a revision request', () => {
  const { p, task, send, read, db } = fixture()
  try {
    task.review = policy({ size: 'L' })
    insert(p, task)
    const review = { step: 'experience', artifact: 'mock', note: '体验' }
    send({ ...review, op: 'review' })
    const request = read().approval!.id
    send({
      op: 'answer',
      choice: 'revise',
      replyRef: 'real_feedback',
      verified: true,
      request,
      note: '修改标题',
    })
    expect(status(read()).authority.delegatedStep).toBeUndefined()
    expect(() =>
      send({ ...decision, category: 'requirements', step: 'experience', artifact: 'revised' }),
    ).toThrow()
  } finally {
    db.finish(false)
  }
})
it('previews the narrowest permitted route without performing any update or writing fake answers', () => {
  const { p, task, db } = fixture(1)
  try {
    insert(p, task)
    vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    const route = (category: string, risk = 'low', reversible = true) =>
      run({ action: 'act', arg: '1' }, { action: 'consult', category, risk, reversible }, execute)
    expect(route('technical')).toMatchObject({ route: 'lead' })
    expect(route('technical', 'high')).toMatchObject({ route: 'user' })
    expect(route('local', 'low', false)).toMatchObject({ route: 'user' })
    expect(route('operations')).toMatchObject({ route: 'user' })
    expect(route('unknown')).toMatchObject({ route: 'user' })
    expect(db.one('SELECT count(*) n FROM events')!.n).toBe(0)
  } finally {
    db.finish(false)
  }
})

it('allows a technical tradeoff without satisfying any formal review, but preserves asked and protected actions', () => {
  const { p, task, send, read, db } = fixture()
  try {
    insert(p, task)
    const review = read().review
    expect(send({ ...decision, category: 'architecture', risk: 'high' })).toHaveProperty('decisionId')
    expect(read().review).toEqual(review)
    expect(() => send({ ...decision, category: 'architecture', step: 'solution' })).toThrow()
    for (const category of ['operations', 'change', 'workflow', 'acceptance', 'publish', 'delete', 'unknown'])
      expect(() => send({ ...decision, category })).toThrow()
    expect(() => send({ ...decision, role: '测试工程师' })).toThrow()
  } finally {
    db.finish(false)
  }
})

it('preserves a user-required step when a combined review is split and asks only for the required material', () => {
  const { p, task, send, read, db } = fixture()
  try {
    task.review = policy({ size: 'L', requiredSteps: ['prototype'] })
    insert(p, task)
    send({ ...decision, category: 'requirements', step: 'requirements', artifact: 'doc' })
    expect(status(read()).authority.delegatedStep).toBeUndefined()
    expect(() => send({ ...decision, category: 'prototype', step: 'prototype', artifact: 'mock' })).toThrow()
  } finally {
    db.finish(false)
  }
})
it('refuses authority changes on stale native tasks even when the local ticket was not yet closed', () => {
  const { p, task, send, db } = fixture()
  try {
    insert(p, task)
    db.run(
      'INSERT INTO native VALUES(?,?,?)',
      1,
      JSON.stringify({ chat: lead, status: 'done', title: task.title }),
      9,
    )
    db.commit()
    expect(() =>
      send({ op: 'authority', verified: true, replyRef: 'reply', note: '授权', level: 2 }),
    ).toThrow()
  } finally {
    db.finish(false)
  }
})
it('never silently bypasses an explicit manual workflow step', () => {
  const { p, task, send, read, db } = fixture()
  try {
    task.review = policy({ size: 'S' })
    task.workflow = {
      name: 'manual',
      revision: 'a',
      team: 'A',
      current: 0,
      completed: [],
      stages: [[{ kind: 1, label: 'confirm', role: '用户', roleId: 'user', work: 'review', fail: 0 }]],
    }
    insert(p, task)
    expect(() => send({ ...decision, step: 'workflow', artifact: 'file' })).toThrow()
    expect(status(read())).toMatchObject({ reviewStep: 'workflow' })
    expect(() => send({ op: 'build', note: 'start' })).toThrow()
  } finally {
    db.finish(false)
  }
})

it.each([0, 1, 2] as const)(
  'routes a proposed tradeoff once, to the lead or to a real user at L%i',
  (level) => {
    const { p, task, read, db } = fixture(level)
    try {
      insert(p, task)
      vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
      vi.spyOn(coord, 'identity').mockReturnValue([{ id: lead, home: false }, new Set([lead])])
      const card = {
        number: 1,
        owner: { botId: 'boss' },
        version: 1,
        status: 'in_progress',
        title: task.title,
        chat: { id: lead },
        updatedAt: 1,
      }
      const calls = vi
        .spyOn(coord, 'cli')
        .mockImplementation((_exe, ...args) => (args[2] === 'show' ? { item: card } : {}))
      const result = run({ action: 'act', arg: '1' }, { action: 'decision', ...issue }, execute)
      if (level === 0) {
        expect(result).toMatchObject({ awaiting: 'user' })
        expect(calls.mock.calls.filter((a) => a.includes('--ask'))).toHaveLength(1)
        const request = read().approval!.id
        const answer = (choice: string, replyRef: string) =>
          execute({
            action: 'apply',
            arg: JSON.stringify({
              op: 'answer',
              item: 1,
              request,
              rev: read().rev,
              version: 1,
              event: replyRef,
              replyRef,
              verified: true,
              choice,
              note: '按原计划处理',
            }),
            orca: null,
            sandbox: null,
          })
        answer('hold', 'hold1')
        expect(read().approval?.id).toBe(request)
        answer('cancel', 'deny')
        expect(read().stage).toBe('plan')
        expect(read().review?.accepted).toEqual({})
        expect(readCards(p, 'run', 1)).toMatchObject({
          decisionStats: { human: 1, autonomous: 0, avoidable: 0 },
        })
      } else {
        expect(result).toMatchObject({ decisionId: expect.any(String) })
        expect(read().stage).toBe('plan')
        expect(calls.mock.calls.every((c) => !c.includes('--ask'))).toBe(true)
      }
    } finally {
      db.finish(false)
    }
  },
)
it('keeps one-off authority local to this request when it is later reopened', () => {
  const { p, task, db, send, read } = fixture(0)
  try {
    insert(p, task)
    send({ op: 'authority', level: 2, verified: true, note: '本次授权', replyRef: 'auth' })
    db.run("UPDATE tickets SET data=json_set(data,'$.stage','done')")
    db.commit()
    send({ op: 'reopen', note: '调整列表', criteria: ['read'] })
    expect(status(read()).authority.level).toBe(0)
  } finally {
    db.finish(false)
  }
})

it('replays a proposal without creating a second approval or changing its original intent', () => {
  const { p, task, db, send, read } = fixture(0)
  try {
    insert(p, task)
    const propose = { ...issue, op: 'request-decision', event: 'choice1', rev: 1 }
    send(propose)
    const id = read().approval?.id
    expect(send(propose)).toEqual({ duplicate: true, item: 1 })
    expect(read().approval?.id).toBe(id)
    expect(() => send({ ...propose, impact: 'expanded' })).toThrow('事件号')
  } finally {
    db.finish(false)
  }
})
it('prevents ordinary choices from standing in for a formal review or an operational permit', () => {
  const { p, task, db, send, read } = fixture(1)
  try {
    insert(p, task)
    for (const category of ['prototype', 'solution', 'operations', 'workflow', 'repair', 'change'])
      expect(() => send({ ...issue, op: 'request-decision', category })).toThrow()
    expect(() => send({ ...issue, op: 'request-decision', operation: 'restart' })).toThrow()
    expect(read().review?.accepted).toEqual({})
    expect(read()).not.toHaveProperty('opsGrant')
  } finally {
    db.finish(false)
  }
})

it('posts a skip as its own native approval even for L2 with the option to keep the original workflow', () => {
  const { p, task, db, read } = fixture()
  try {
    task.stage = 'build'
    delete task.review
    task.workflow = {
      name: 'flow',
      mode: 'strict',
      team: 'qa',
      revision: 'r1',
      current: 0,
      completed: [],
      stages: [[{ label: '界面', role: '前端工程师', kind: 0, roleId: 'front', work: '页面', fail: 1 }]],
    }
    insert(p, task)
    vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    vi.spyOn(coord, 'identity').mockReturnValue([{ id: lead, home: false }, new Set([lead])])
    const cli = vi.spyOn(coord, 'cli').mockReturnValue({
      item: {
        number: 1,
        owner: { botId: 'boss' },
        version: 1,
        status: 'in_progress',
        title: task.title,
        chat: { id: lead },
        updatedAt: 1,
      },
    })
    expect(
      run(
        { action: 'act', arg: '1' },
        { action: 'workflow-skip', workflowIndex: 0, role: '前端工程师', note: '接口内部调整' },
        execute,
      ),
    ).toMatchObject({ cardUpdate: '已提交原生待确认' })
    const prompt = cli.mock.calls.find((args) => args.includes('needs-you'))
    expect(prompt?.join(' ')).toMatch(/跳过.*界面/s)
    expect(prompt?.at(-1)).toBe('保留原流程')
    expect(read().workflow?.completed).toEqual([])
  } finally {
    db.finish(false)
  }
})
