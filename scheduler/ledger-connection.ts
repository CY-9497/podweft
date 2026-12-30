import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { Store } from '../engine/store'
import { joinPath, type FilePath } from './paths'
import { ensure, ValueError } from './collections'

// Like the worker, the CLI uses Store for named rows and parameter binding.
// Explicit lifecycle lets a CLI call commit a receipt before notifying Orca.
export class Connection extends Store {
  managed = false
  readonly filename: string
  constructor(file: FilePath | string, opts: { readOnly?: boolean; timeout?: number } = {}) {
    const filename = String(file)
    if (opts.readOnly && !existsSync(filename)) throw new ValueError('找不到调度台账', 'ledger_missing')
    super(new DatabaseSync(filename, { readOnly: opts.readOnly }))
    this.filename = filename
    this.db.exec('PRAGMA busy_timeout=' + Math.trunc((opts.timeout ?? 5) * 1000))
  }
  commit() {
    if (this.db.isTransaction) this.db.exec('COMMIT')
  }
  rollback() {
    if (this.db.isTransaction) this.db.exec('ROLLBACK')
  }
  finish(ok: boolean) {
    try {
      if (this.managed && ok) this.commit()
      else this.rollback()
    } finally {
      this.db.close()
    }
  }
}
export function ledger(home: FilePath | string, write = false) {
  const f = joinPath(home, 'state.sqlite')
  ensure(f.isFile(), '找不到调度台账', 'ledger_missing')
  const db = new Connection(f, { readOnly: !write, timeout: 10 })
  try {
    db.run(write ? 'BEGIN IMMEDIATE' : 'BEGIN')
    db.managed = true
    return db
  } catch (e) {
    db.finish(false)
    throw e
  }
}
export const transaction = (home: FilePath | string) => ledger(home, true)
