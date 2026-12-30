import { Invalid } from '../engine/config'
import { planLocalQueue, queueSnapshot } from '../engine/queue'
import type { QueueTicket, Request } from '../engine/model'
import * as account_pool from './account-source'
import * as projects from './registry'
import { ValueError, type Connection } from './runtime'
function snapshot(db: Connection, tickets: readonly QueueTicket[], request?: Request) {
  const { native, needsPool } = queueSnapshot(db, tickets, request)
  let inventory = new Map<string, string[]>()
  if (needsPool) {
    try {
      inventory = new Map(Object.entries<string[]>(account_pool.inventory(db)))
    } catch (error) {
      // A broken pool must not lock the user out of unrelated non-account work.
      if (!(error instanceof ValueError) && !(error instanceof Invalid)) throw error
    }
  }
  return planLocalQueue({
    tickets,
    native,
    request,
    inventory,
    projects: projects.config(db),
    held: account_pool.holds(db),
    now: Date.now() / 1000,
  })
}
export const plan = (db: Connection, tickets: readonly QueueTicket[], request?: Request) =>
  snapshot(db, tickets, request).grants
export const available = (db: Connection, tickets: readonly QueueTicket[]) => snapshot(db, tickets).ready
