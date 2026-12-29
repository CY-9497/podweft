import { Store } from '../engine/store'
import { decodeLedger } from '../engine/codec'
import type { LedgerTask } from './commands'
import type { Connection } from './runtime'
export function readTasks(db: Connection): LedgerTask[] {
  const data = new Store(db.db).all('SELECT data FROM tickets').map((r) => decodeLedger<LedgerTask>(r.data))
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return data.sort(
    (a, b) => compare(a.priority, b.priority) || compare(a.created, b.created) || a.item - b.item,
  )
}
