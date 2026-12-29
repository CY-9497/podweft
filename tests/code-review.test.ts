import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { sandbox, stamp } from './fixture'
import { apply, dispatch_context, execute, fresh, mutate } from '../scheduler/rd'
import { QA, REVIEWER } from '../scheduler/roles'
import {
  decideReview,
  finishReview,
  freezeReview,
  requireReview,
  requireReviewBinding,
  reserveReview,
  submitReview,
  type ReviewReport,
} from '../scheduler/code-review'
import { git, Connection, Path, sys } from '../scheduler/runtime'
import { fingerprint, guides, registry, tickets } from '../scheduler/projects'
import { status } from '../scheduler/actions-status'
import * as coord from '../scheduler/coord'
import { completePinned, pinStep, type Workflow } from '../engine/workflow'
import type { LedgerEvent } from '../scheduler/commands'

const lead = randomUUID(),
  reviewer = randomUUID(),
  qa = randomUUID(),
  ref = 'msg_review',
  note = '核对新增范围'
const developer = '后端工程师'
const finding = {
  id: 'CR-1',
  level: 'P1' as const,
  file: 'change.ts',
  line: 1,
  problem: '缺少空值分支',
  suggestion: '补齐边界',
  evidence: '空数组首项为空',
}
const decision = {
  op: 'review-decision' as const,
  reviewed: true as const,
  candidate: 'current',
  decision: 'fix' as const,
  owner: developer,
  note,
}
function workflow(): Workflow {
  return {
    name: '审查',
    team: 'demo',
    revision: 'template-1',
    current: 0,
    completed: [],
    stages: [[{ label: '独立代码审查', roleId: 'review', role: REVIEWER, kind: 0, work: '差异', fail: 1 }]],
  }
}
function fixture() {
  const t = fresh({ item: 1, criteria: ['read'], project: 'Demo', title: '查询' }, stamp)
  t.run = 'run-1'
  t.coordinatorChat = lead
  t.teamScope = {
    team: 'demo',
    revision: 1,
    bots: { [REVIEWER]: { id: 'bot-r', name: '独立审查' }, [QA]: { id: 'bot-q', name: '独立验收' } },
  }
  t.stage = 'test'
  t.tester = QA
  t.candidate = 'current'
  t.workspace = { mode: 'write', head: 'head', base: 'base' }
  t.build = { version: 1, candidate: t.candidate, head: 'head', environment: 'lab', validation: 'source' }
  t.chats = { [REVIEWER]: reviewer, [QA]: qa }
  return t
}
function report(t: ReturnType<typeof fixture>, level?: 'P0' | 'P1' | 'P2' | 'P3'): ReviewReport {
  const { candidate, base, head } = t.codeReview!
  return {
    candidate,
    base,
    head,
    evidence: '已核查分支和测试覆盖',
    findings: level ? [{ ...finding, level }] : [],
  }
}
it('requires a distinct bound reviewer only on a matching code candidate', () => {
  const t = fixture()
  freezeReview(t)
  expect(t.codeReview?.status).toBe('skipped')
  t.strategy = { exposure: 'high' }
  freezeReview(t)
  expect(t.codeReview?.status).toBe('pending')
  expect(() => requireReview(t)).toThrow('未通过')
  freezeReview(t, 'off')
  expect(t.codeReview?.status).toBe('skipped')
  t.teamScope!.bots[QA].id = 'bot-r'
  expect(() => freezeReview(t, 'all')).toThrow('绑定独立')
  delete t.teamScope
  expect(() => requireReviewBinding(t.teamScope, 'all', {})).toThrow('再受理')
  requireReviewBinding(t.teamScope, 'all', { mode: 'report' })
  freezeReview(t)
  expect(t.codeReview?.required).toBe(false)
  t.codeReviewRequired = true
  expect(() => freezeReview(t)).toThrow('绑定独立')
  t.workspace!.mode = 'runtime'
  freezeReview(t, 'all')
  expect(t.codeReview).toBeUndefined()
  const low = fixture()
  low.codeReviewRequired = true
  freezeReview(low)
  expect(low.codeReview?.required).toBe(true)
})
it('keeps failed and undecided review nodes open until a matching pass', () => {
  const t = fixture(),
    flow = workflow(),
    job = { role: REVIEWER }
  t.workflow = flow
  freezeReview(t)
  expect(t.codeReview).toMatchObject({ required: true, reason: '已发布流程指定代码审查' })
  pinStep(flow, job)
  completePinned(flow, { op: 'release', completed: true }, job)
  completePinned(flow, { op: 'release', reviewStatus: 'decision' }, job)
  expect(flow.current).toBe(0)
  completePinned(flow, { op: 'review-decision', reviewStatus: 'blocked' }, job)
  expect(flow.failure).toMatchObject({ role: REVIEWER, action: 'decide' })
  completePinned(flow, { op: 'release', reviewStatus: 'passed' }, job)
  expect(flow.current).toBe(1)
  expect(flow.failure).toBeUndefined()
})
it.each([true, false])(
  'respects a sequential workflow before offering parallel work (QA first %s)',
  (qaFirst) => {
    const t = fixture(),
      flow = workflow()
    flow.stages.push([{ ...flow.stages[0][0], role: QA, roleId: 'qa', label: '验收' }])
    if (qaFirst) flow.stages.reverse()
    t.workflow = flow
    freezeReview(t)
    const first = qaFirst ? QA : REVIEWER,
      other = qaFirst ? REVIEWER : QA
    expect(status(t).dispatch?.role).toBe(first)
    expect(() => apply(t, { op: 'reserve', role: other, job: 'wrong', note }, [t], null)).toThrow(
      '当前流程须先派',
    )
    t.jobs.first = { role: first, ref: 'msg_first', resources: [] }
    expect(status(t).dispatch).toBeUndefined()
  },
)
it('rejects substituted actors, missing evidence, write resources and stale candidates', () => {
  const t = fixture()
  freezeReview(t, 'all')
  t.jobs.review = { role: REVIEWER, chat: reviewer, ref, resources: [] }
  const reserve = { op: 'reserve' as const, role: REVIEWER, job: 'review', note }
  expect(() => reserveReview(t, reserve, ['file:/tree'])).toThrow('只读')
  expect(() => reserveReview(t, { ...reserve, environmentMode: 'exclusive' }, [])).toThrow('只读')
  expect(() => submitReview(t, { job: 'review', ref, report: report(t) }, qa)).toThrow('原会话')
  expect(() =>
    submitReview(t, { job: 'review', ref, report: { ...report(t), evidence: '' } }, reviewer),
  ).toThrow('evidence')
  expect(() =>
    submitReview(t, { job: 'review', ref, report: { ...report(t), head: 'prior' } }, reviewer),
  ).toThrow('冻结')
  expect(() =>
    apply(t, { op: 'release', job: 'review', ref, confirmed: true, completed: true, note }, [t], null),
  ).toThrow('有效回执')
  expect(() => finishReview(t, t.jobs.review)).toThrow('有效回执')
})
it.each(['P0', 'P1', 'P2', 'P3'] as const)('applies %s independently of QA', (level) => {
  const t = fixture()
  freezeReview(t, 'all')
  finishReview(t, { role: REVIEWER, chat: reviewer, ref, resources: [], reviewReport: report(t, level) })
  expect(t.testRef).toBeUndefined()
  const accept = { ...decision, decision: 'accept' as const }
  if (level === 'P0' || level === 'P1') {
    expect(() => decideReview(t, accept)).toThrow('必须修复')
    expect(() => requireReview(t)).toThrow('未通过')
    return
  }
  if (level === 'P2') {
    expect(() => requireReview(t)).toThrow('未通过')
    decideReview(t, accept)
  }
  requireReview(t)
  t.workspace!.head = 'changed'
  expect(() => requireReview(t)).toThrow('冻结')
})
it('checks only the delta and escalates the same issue after two unsuccessful repairs without inventing QA failure', () => {
  const t = fixture()
  for (let i = 0; i < 3; i++) {
    t.stage = 'test'
    t.candidate = t.build!.candidate = 'v' + i
    t.workspace!.head = t.build!.head = 'h' + i
    freezeReview(t, 'all')
    expect(t.codeReview!.base).toBe(i ? 'h' + (i - 1) : 'base')
    if (i) expect(t.codeReview?.recheck?.[0].id).toBe('CR-1')
    finishReview(t, {
      role: REVIEWER,
      chat: reviewer,
      ref: ref + i,
      resources: [],
      reviewReport: report(t, 'P1'),
    })
    apply(t, { ...decision, candidate: t.candidate }, [t], null)
    expect(t.stage).toBe(i === 2 ? 'escalate' : 'fix')
  }
  expect(t.testRef).toBeUndefined()
  expect(t.rounds).toBe(2)
  apply(t, { op: 'ruling', owner: developer, reviewed: true, note: '改用新方案' }, [t], null)
  expect(t.repair?.ruling).toMatchObject({ reviewRef: ref + '2' })
})
it('persists parallel QA and review against a real candidate, through the original bound chat only', () => {
  const p = sandbox(),
    db = new Connection(p.db)
  try {
    const root = join(p.home, 'review repo')
    mkdirSync(root)
    git(root, 'init', '-b', 'dev')
    git(root, 'config', 'user.name', 'Review Test')
    git(root, 'config', 'user.email', 'review@example.invalid')
    git(root, 'config', 'commit.gpgsign', 'false')
    git(root, 'config', 'core.hooksPath', join(p.home, 'no-hooks'))
    git(root, 'commit', '--allow-empty', '-m', '初始版本')
    const base = git(root, 'rev-parse', 'HEAD')
    writeFileSync(join(root, 'change.ts'), 'export const n = 1')
    git(root, 'add', 'change.ts')
    git(root, 'commit', '-m', '本轮变更')
    const head = git(root, 'rev-parse', 'HEAD')
    writeFileSync(
      join(p.base, 'projects.json'),
      JSON.stringify({
        projects: {
          demo: {
            root,
            name: 'Demo',
            personalBranch: 'dev',
            integrationBranch: 'main',
            environment: 'lab',
            codeReview: 'all',
          },
        },
      }),
    )
    writeFileSync(
      join(p.base, 'environments.json'),
      JSON.stringify({ environments: { lab: { mode: 'single', services: ['local/app'] } } }),
    )
    const t = fixture()
    t.workspace = { mode: 'write', kind: 'primary', path: root, branch: 'dev', base, head, generation: 1 }
    t.stage = 'build'
    t.workflow = workflow()
    t.candidate = ''
    Object.assign(t, {
      projectId: 'demo',
      policyHash: fingerprint(registry(db, 'demo')),
      skillVersion: guides(root),
      environment: 'lab',
      dataScope: 'demo/item-1',
    })
    db.execute('INSERT INTO tickets VALUES(?,?)', [1, JSON.stringify(t)])
    const read = () => tickets(db)[1]
    const run = (x: object, actor: string = lead) =>
      mutate(db, { ...x, item: 1, rev: read().rev, version: 1, event: randomUUID() } as LedgerEvent, actor)
    run({ op: 'candidate', candidate: 'current', validation: 'source' })
    const pass = {
      op: 'verdict',
      result: 'PASS',
      candidate: 'current',
      independent: true,
      passed: ['read'],
      evidence: '原岗已核验',
    }
    expect(() => run(pass)).toThrow('实测回执')
    expect(status(read()).dispatch?.role).toBe(REVIEWER)
    run({ op: 'reserve', role: REVIEWER, job: 'review', note })
    run({ op: 'attach', job: 'review', ref, chat: reviewer })
    expect(status(read()).dispatch?.role).toBe(QA)
    run({ op: 'reserve', role: QA, job: 'qa', environmentMode: 'exclusive', note })
    run({ op: 'attach', job: 'qa', ref: 'msg_test', chat: qa })
    expect(read().jobs.review.resources).toEqual(['slot:1/review'])
    expect(dispatch_context(db, ref)).toMatchObject({ codeReview: { base, head, readOnly: true } })
    const data = report(read(), 'P2')
    const posted = { op: 'code-review', job: 'review', ref, report: data }
    expect(() => run(posted)).toThrow('独立提交')
    expect(() =>
      run({ ...posted, report: { ...data, findings: [{ ...finding, file: 'unrelated.ts' }] } }, reviewer),
    ).toThrow('差异')
    const input = vi.spyOn(sys.stdin, 'read').mockReturnValue(JSON.stringify(data))
    const cli = vi.spyOn(coord, 'cli').mockReturnValue({
      bot: '独立审查',
      bots: [{ id: 'bot-r', name: '独立审查' }],
      chats: [{ id: reviewer, self: true }],
    })
    vi.spyOn(coord, 'manager_item').mockReturnValue({
      number: 1,
      version: 1,
      status: 'in-progress',
      title: t.title,
      updatedAt: Date.now(),
      owner: { botId: 'lead' },
      chat: { id: lead },
    })
    const previous = { ...finding, rechecks: 0 }
    const interim = read()
    interim.codeReview!.recheck = [previous]
    expect(() => submitReview(interim, { ...posted, report: report(interim) }, reviewer)).toThrow('复审')
    expect(() => submitReview(interim, posted, reviewer)).toThrow('阻断项')
    submitReview(
      interim,
      { ...posted, report: { ...report(interim), resolved: [{ id: 'CR-1', evidence: '新增空值判断' }] } },
      reviewer,
    )
    finishReview(interim, interim.jobs.review)
    requireReview(interim)
    db.commit()
    vi.spyOn(Path, 'home').mockReturnValue(Path(p.home))
    cli.mockReturnValueOnce({ bots: [{ id: 'different-bot', name: '独立审查' }] })
    expect(() => execute({ action: 'code-review', arg: ref, sandbox: null, orca: null })).toThrow(
      '原 Bot 身份',
    )
    expect(execute({ action: 'code-review', arg: ref, sandbox: null, orca: null })).toMatchObject({
      registered: true,
      item: 1,
      job: 'review',
    })
    expect(cli).toHaveBeenCalledWith(null, 'bot', 'chats', '--bot', '独立审查')
    expect(input).toHaveBeenCalledTimes(2)
    expect(() => run(posted, reviewer)).toThrow('一次')
    run({ op: 'release', job: 'qa', ref: 'msg_test', confirmed: true, completed: true, note })
    expect(() => run(pass)).toThrow('在途')
    expect(() => run({ ...decision, decision: 'accept' })).toThrow('在途')
    run({ op: 'release', job: 'review', ref, confirmed: true, completed: true, note })
    expect(read().testRef).toBe('msg_test')
    expect(status(read()).awaiting).toBe('review-decision')
    expect(() => run(pass)).toThrow('代码审查')
    expect(read().workflow?.current).toBe(0)
    run({ ...decision, decision: 'accept' })
    expect(read().workflow?.current).toBe(1)
    run(pass)
    expect(read().stage).toBe('done')
  } finally {
    vi.restoreAllMocks()
    db.finish(false)
  }
}, 30000)
