import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { locations, initialize, withDb, type Ticket, type Paths, type Row } from '../engine/store'
const roots: string[] = []
export function sandbox(init = true) {
  const home = mkdtempSync(join(tmpdir(), 'pw-spec-'))
  roots.push(home)
  const p = locations(home, home)
  mkdirSync(p.cache)
  if (init) initialize(p)
  return p
}
afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true })
})
export const stamp = '2026-01-01T00:00:00Z'
export function sample(item = 1, extra: Row = {}): Ticket {
  return {
    item,
    title: 'Sample',
    created: stamp,
    updated: stamp,
    stage: 'build',
    jobs: {},
    version: 1,
    rev: 1,
    ...extra,
  }
}
export function insert(p: Paths, ...tickets: Ticket[]) {
  withDb(
    p.db,
    (db) => {
      for (const t of tickets) db.run('INSERT INTO tickets VALUES (?,?)', t.item, JSON.stringify(t))
    },
    'write',
  )
}
