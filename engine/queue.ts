import { itemStatus } from '../host/item-status'
import { type Store, type Row, uid, canonicalJson } from './store'
import { type State, type Config, inventory, Invalid } from './config'
import type { Destination, NativeCard, QueueInput, QueueTicket, Request } from './model'
import { expandSystemPath } from './platform-path'
import { planQueue, queued } from './queue-policy'
export { overlap } from './resource-policy'
export type { Destination } from './model'
export function mirror(db: Store, id: number): Row | undefined {
  if (!db.has('native')) return
  const row = db.one('SELECT data,version FROM native WHERE id=?', id)
  if (row) {
    const card = JSON.parse(row.data)
    if (typeof card.status === 'string') card.status = itemStatus(card.status)
    return { ...card, nativeVersion: row.version }
  }
}

// Build the alias table once per snapshot. Keep the policy pure and never
// rewrite the project config or the ledger used for revision checks.
export function workspaceAliases(tickets: readonly QueueTicket[], roots: Iterable<string>) {
  const aliases = new Map<string, string>()
  const add = (p: string) => {
    if (!aliases.has(p) && (p.includes('~') || process.platform === 'darwin'))
      aliases.set(p, expandSystemPath(p))
  }
  for (const root of roots) add(root)
  for (const t of tickets) if (t.workspace?.path && !t.workspace.removed) add(t.workspace.path)
  return aliases
}
export function queueSnapshot(db: Store, tickets: readonly QueueTicket[], request?: Request) {
  const native = new Map<number, NativeCard>()
  let needsPool = !!request?.[2].pool
  for (const t of tickets) {
    if (!queued(t) && t.item !== request?.[0]) continue
    const card = mirror(db, t.item)
    if (card) native.set(t.item, card)
    if (!needsPool) needsPool = Object.values({ ...t.slotWait, ...t.accountWait }).some((w) => !!w.pool)
  }
  return { native, needsPool }
}
export function planLocalQueue(input: QueueInput) {
  const roots = new Set<string>()
  for (const t of input.tickets) {
    if (!t.projectId || (!t.workspaceWait && t.stage !== 'integrate')) continue
    const root = input.projects.projects?.[t.projectId]?.root
    if (root) roots.add(root)
  }
  return planQueue(input, roots.size ? workspaceAliases(input.tickets, roots) : undefined)
}
export function available(db: Store, cfg: Config, { tickets, held }: State): Destination[] {
  const { native, needsPool } = queueSnapshot(db, tickets)
  let pools = new Map<string, string[]>()
  if (needsPool) {
    try {
      pools = inventory(cfg['account-pools'])
    } catch (e) {
      // Availability must fail closed for bad identities without stalling unrelated leases.
      if (!(e instanceof Invalid)) throw e
    }
  }
  return planLocalQueue({
    native,
    inventory: pools,
    tickets,
    now: Date.now() / 1000,
    projects: cfg.projects,
    held,
  }).ready
}
export interface WakeRecord {
  id: string
  status: 'pending' | 'verify' | 'sent'
  target: Destination
  since: number
}
export const pending = (db: Store): WakeRecord[] =>
  db.all("SELECT data FROM config WHERE name LIKE 'wake:%'").map((r) => JSON.parse(r.data))
export function notifications(
  db: Store,
  before: readonly Destination[],
  after: readonly Destination[],
  local?: number | null,
) {
  const records = pending(db),
    wake: Destination[] = []
  const keys = new Set(before.map(canonicalJson)),
    active = new Set(after.map(canonicalJson))
  for (const r of records) {
    const key = canonicalJson(r.target)
    if (!active.has(key)) db.run('DELETE FROM config WHERE name=?', 'wake:' + r.id)
    keys.add(key)
  }
  for (const target of after) {
    const key = canonicalJson(target)
    if (!target.coordinatorChat || target.item === local || keys.has(key)) continue
    keys.add(key)
    const id = uid()
    db.put('wake:' + id, { id, target, status: 'pending', since: Date.now() / 1000 })
    wake.push(target)
  }
  return wake
}
