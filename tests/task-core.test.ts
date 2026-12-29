import { expect, it } from 'vitest'
import { nonempty, at } from '../scheduler/collections'
import { readFileSync } from 'node:fs'
import {
  card,
  fresh,
  append_small,
  advance_batch,
  import_native,
  native_view,
  save_proof,
} from '../scheduler/rd'
import { Connection } from '../scheduler/runtime'
import { sandbox, stamp } from './fixture'
const task = () => fresh({ item: 2, title: '事项', project: '例子', criteria: ['打开'] }, stamp)
it('keeps transition code independent of the CLI entry module', () => {
  for (const module of [
    'transition',
    'transition-stage',
    'transition-reserve',
    'transition-receipt',
    'transition-verdict',
    'next-step',
    'casebook',
    'schedule',
    'handoff',
  ]) {
    expect(readFileSync('scheduler/' + module + '.ts', 'utf8'), module).not.toMatch(/from ['"]\.\/rd['"]/)
  }
})
it('accepts compatible items once, then defers later work and retains batch evidence', () => {
  const t = Object.assign(task(), { projectId: 'app', smallBatch: true })
  const add = (ac: string) =>
    append_small(t, {
      op: 'append',
      projectId: 'app',
      risk: 'low',
      criteria: [ac],
      note: '补充',
      compatible: true,
    })
  add('保存')
  expect(() => add('保存')).toThrow(/重复/)
  t.stage = 'build'
  add('刷新')
  add('返回')
  expect(t.criteria).toEqual(['打开', '保存', '刷新'])
  expect(t.nextBatch).toEqual(['返回'])
  expect(card(t).summary).toContain('本批 3 项 · 后续 1 项')
  t.stage = 'done'
  t.candidate = 'candidate-1'
  advance_batch(t)
  expect(t).toMatchObject({
    stage: 'plan',
    criteria: ['返回'],
    version: 2,
    batches: [{ version: 1, candidate: 'candidate-1' }],
  })
  expect(() => add('保存')).toThrow(/重复/)
})
it('invalidates stale evidence and ignores other roles', () => {
  const t = task()
  t.stage = 'test'
  const qa = { role: '测试工程师', ref: 'm' }
  save_proof(t, qa, true)
  save_proof(t, { role: '后端工程师', ref: 'x' }, false)
  expect(t.testRef).toBe('m')
  save_proof(t, qa, false)
  expect(t.testRef).toBeUndefined()
})
it('imports only the same native owner and keeps newer native metadata', () => {
  const p = sandbox(),
    db = new Connection(p.db)
  try {
    const item = {
      number: 2,
      title: '事项',
      status: 'needs_you',
      chat: { id: 'chat' },
      owner: { botId: 'lead' },
      updatedAt: 1712000123250,
      version: 3,
    }
    const save = (x: typeof item) => import_native(db, { botId: 'lead', items: [x] })
    save(item)
    save({ ...item, status: 'done', version: 1 })
    expect(native_view(db, [])).toMatchObject([{ stage: 'decision', status: 'needs-you', item: 2 }])
    const t = task()
    t.synced = 7
    expect(native_view(db, [t])).toEqual([])
    expect(t.synced).toBe(0)
    expect(() => import_native(db, { botId: 'other', items: [] })).toThrow(/负责人/)
  } finally {
    db.finish(false)
  }
})

it('preserves missing-field and empty-collection semantics across old ledger shapes', () => {
  expect([null, false, 0, '', [], {}, new Set(), new Map()].map(nonempty)).toEqual(Array(8).fill(false))
  expect([[''], { count: 0 }, new Map([['id', 1]]), '0'].every(nonempty)).toBe(true)
  expect(at({ ready: false }, 'ready')).toBe(false)
  expect(() => at({}, 'missing')).toThrow(/缺少字段/)
})
