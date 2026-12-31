import { mkdtempSync, mkdirSync, realpathSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach } from 'vitest'
import { locations, initialize, withDb, type Ticket, type Paths, type Row } from '../engine/store'
const roots: string[] = []
// The schema is constant within one test file. Seed a new private database
// from closed, empty bytes. Never share a connection or relax durability.
let emptyLedger: Buffer | undefined
export function sandbox(init = true) {
  // TEMP can contain an 8.3 profile name on GitHub's Windows runners.
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'pw-spec-')))
  roots.push(home)
  const p = locations(home, home)
  mkdirSync(p.cache)
  if (init) {
    if (!emptyLedger) {
      initialize(p)
      emptyLedger = readFileSync(p.db)
    } else {
      mkdirSync(p.base)
      writeFileSync(p.db, emptyLedger, { flag: 'wx', mode: 0o600 })
    }
  }
  return p
}
afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true })
})
// Use the original spelling supplied by the OS for mixed-path regression tests.
export const tempHome = (home: string) => join(tmpdir(), basename(home))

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
