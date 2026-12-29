import { Store } from '../engine/store'
import { queueSnapshot } from '../engine/queue'
import { planQueue } from '../engine/queue-policy'
import type { QueueTicket, Request } from '../engine/model'
import * as account_pool from './account-source'
import * as projects from './registry'
import * as R from './runtime'
function snapshot(db: R.Connection, tickets: readonly QueueTicket[], request?: Request) {
  const { native, needsPool } = queueSnapshot(new Store(db.db), tickets, request)
  let inventory = new Map<string, string[]>()
  if (needsPool) {
    try {
      inventory = new Map(Object.entries<string[]>(account_pool.inventory(db)))
    } catch (error) {
      // A broken pool must not lock the user out of unrelated non-account work.
      if (!(error instanceof R.ValueError)) throw error
    }
  }
  return planQueue({
    tickets,
    native,
    request,
    inventory,
    projects: projects.config(db),
    held: account_pool.holds(db),
    now: R.time.time(),
  })
}
export const plan = (db: R.Connection, tickets: readonly QueueTicket[], request?: Request) =>
  snapshot(db, tickets, request).grants
export const available = (db: R.Connection, tickets: readonly QueueTicket[]) => snapshot(db, tickets).ready
