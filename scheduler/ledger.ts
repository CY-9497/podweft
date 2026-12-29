import { ledger, type Connection, type FilePath } from './runtime'

// Keep the CLI's existing ledger timeout and BEGIN IMMEDIATE behavior. Host
// calls must run outside this callback, after the claim commits.
export function withLedger<T>(home: FilePath | string, write: boolean, work: (db: Connection) => T): T {
  const db = ledger(home, write)
  let success = false
  try {
    const result = work(db)
    success = true
    return result
  } finally {
    db.finish(success)
  }
}

export { transaction } from './runtime'
