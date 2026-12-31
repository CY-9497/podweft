import { afterEach, expect, it } from 'vitest'
import { Connection } from '../scheduler/runtime'
import { sandbox, stamp, insert, sample } from './fixture'
import {
  candidates,
  carry,
  clean,
  decide,
  extra,
  index_prior,
  record,
  references,
  versions,
} from '../scheduler/evolution'
const opened: Connection[] = []
function scenario() {
  const p = sandbox()
  insert(
    p,
    sample(4, { projectId: 'demo', title: '目录更新', topic: '账单', coordinatorChat: 'lead' }),
    sample(5, { projectId: 'other', title: '目录更新', topic: '账单' }),
  )
  const db = new Connection(p.db)
  opened.push(db)
  return db
}
afterEach(() => {
  for (const db of opened.splice(0)) db.finish(false)
})

const ticket = {
  item: 4,
  projectId: 'demo',
  title: '事项 #2 和前单 #3',
  version: 2,
  criteria: ['A'],
  build: { head: 'abc', validation: 'runtime', runtimeDigest: 'digest' },
}
it('records finished evidence only once per version and carries earlier same-project outcomes', () => {
  const db = scenario()
  record(
    db,
    ticket,
    {
      version: 2,
      result: 'PASS',
      evidence: '核实 C:\\work\\docs\\billing.md',
      observations: { A: { logic: '返回列表' } },
    },
    stamp,
  )
  record(db, ticket, { version: 2, result: 'FAIL', evidence: '不覆盖' }, stamp)
  record(db, ticket, { version: 1, result: 'PASS', passed: ['旧范围'] }, stamp)
  expect(versions(db, 4)).toMatchObject([
    { version: 1, scope: ['旧范围'], head: null },
    {
      version: 2,
      scope: ['A'],
      result: 'PASS',
      conditions: ['A · 返回列表'],
      head: 'abc',
      files: ['billing.md'],
      runtimeDigest: 'digest',
    },
  ])
  expect(
    references({ ...ticket, relatedItem: 2, strategy: { materials: { requirements: '基于 #1 和关联 #5' } } }),
  ).toEqual([1, 2, 3])
  expect(carry(db, { ...ticket, version: 3 })).toMatchObject({ version: 2, summary: '核实 billing.md' })
  expect(carry(db, { ...ticket, item: 6, title: '事项 #4', projectId: 'other' })).toEqual({})
  expect(carry(db, { ...ticket, item: 6, title: '事项 #4' })).toMatchObject({ item: 4, version: 2 })
})
it('does not infer successful delivery from a failed verdict or an external closure', () => {
  const db = scenario()
  for (const [key, data] of Object.entries({
    fail: { op: 'verdict', result: 'FAIL' },
    ignore: { op: 'release' },
    closed: { op: 'release', externalClosure: true },
  })) {
    db.run('INSERT INTO events VALUES(?,?,?,?)', key, 4, stamp, JSON.stringify({ ...data, version: 1 }))
  }
  index_prior(db)
  expect(versions(db, 4)).toMatchObject([{ version: 1, result: 'UNVERIFIED', legacy: true }])
})
it('ranks relevant same-project tickets and requests review on a topic-only match', () => {
  const db = scenario()
  const x = { title: '补充资料', topic: '账单', workType: 'research' }
  expect(candidates(db, 'demo', x)).toMatchObject([{ item: 4, reason: '同主题' }])
  expect(decide(db, 'demo', x, new Set(['lead']), 'entry')).toMatchObject({ checkRelated: [{ item: 4 }] })
  expect(decide(db, 'demo', { ...x, title: '续 #4' }, new Set(['lead']), 'entry')).toMatchObject({
    continueItem: 4,
    action: 'follow',
  })
  expect(decide(db, 'demo', { ...x, title: '续 #4' }, new Set(), 'entry')).toMatchObject({ recover: 4 })
  expect(() => decide(db, 'demo', { relatedItem: 5 }, null, 'entry')).toThrow('核实关联单及项目')
})
it('allows repository-relative delivery files and rejects parent traversal, absolute paths and identities', () => {
  const files = ['docs/spec.md', 'src\\core.ts']
  expect(extra({ deliverySummary: { files } })).toEqual({ files })
  for (const file of [
    '../escape',
    'nested\\..\\file',
    'C:\\work\\private.md',
    '/tmp/spec.md',
    'C:outside.md',
  ]) {
    expect(() => extra({ deliverySummary: { files: [file] } })).toThrow(/相对路径/)
  }
  expect(() => extra({ deliverySummary: { summary: '消息 msg_opaque' } })).toThrow(/会话标识/)
  expect(clean('检查 /Users/example/project/docs/billing.md')).toBe('检查 billing.md')
  expect(clean('核实 /private/var/folders/temp/test.md')).toBe('核实 test.md')
  expect(clean('用户名及密码：样例')).toBe('敏感字段已省略')
})
