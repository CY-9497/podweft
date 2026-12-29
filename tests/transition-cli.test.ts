import { expect, it, vi } from 'vitest'
import { main } from '../scheduler/cli'
import { mutate } from '../scheduler/rd'
import { Connection } from '../scheduler/runtime'
import { sandbox } from './fixture'

it('loads the scheduler through its CLI and re-reads committed transitions in a sandbox', () => {
  const p = sandbox()
  const db = new Connection(p.db)
  try {
    mutate(db, { op: 'new', event: 'open', item: 1, title: '目录', project: 'demo', criteria: ['list'] })
    const plan = { op: 'plan', event: 'plan', item: 1, rev: 1, version: 1, note: '确认范围' }
    expect(mutate(db, plan)).toMatchObject({ rev: 2 })
    expect(mutate(db, plan)).toEqual({ duplicate: true, item: 1 })
    expect(() => mutate(db, { ...plan, event: 'stale' })).toThrow('已变更')
    db.commit()
  } finally {
    db.finish(false)
  }
  const output = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    main('rd', ['list', '--sandbox', p.base])
    expect(output).toHaveBeenCalledTimes(1)
    expect(JSON.parse(output.mock.calls[0][0])).toMatchObject([
      { item: 1, version: 1, rev: 2, stage: 'plan', next: '确认范围', jobs: {} },
    ])
  } finally {
    output.mockRestore()
  }
})
