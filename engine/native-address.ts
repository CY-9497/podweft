import { LEAD } from './labels'
import type { TeamScope } from './role-binding'
import type { Store } from './store'
import { DomainError } from './domain-error'

export interface Address {
  item: number
  nativeNumber?: number
  nativeOwner?: string
  teamScope?: TeamScope
}
export const nativeNumber = (t: Address) => t.nativeNumber ?? t.item
export const nativeOwner = (t: Address) => t.nativeOwner ?? t.teamScope?.bots?.[LEAD]?.id
export const legacyOwner = (db: Store): string | undefined =>
  db.one("SELECT data FROM config WHERE name='bot'")?.data
export function address(db: Store, item: number): Address {
  const row =
    db.one('SELECT data FROM tickets WHERE id=?', item) ?? db.one('SELECT data FROM native WHERE id=?', item)
  return row ? JSON.parse(row.data) : { item }
}
const key = (owner: string, n: number) => 'podweft:card:' + JSON.stringify([owner, n])
// Only the bridge to Orca uses (bot ID, number). All references within a
// ledger keep their existing positive integer, including resource queues.
export function mappedItem(db: Store, owner: string, n: number): number | undefined {
  const link = db.one('SELECT data FROM config WHERE name=?', key(owner, n))
  if (link) return Number(link.data)
  const prior = address(db, n)
  if (
    db.one('SELECT id FROM tickets WHERE id=? UNION SELECT id FROM native WHERE id=?', n, n) &&
    nativeNumber(prior) === n &&
    (nativeOwner(prior) ?? legacyOwner(db)) === owner
  )
    return n
}
export function allocateItem(db: Store, owner: string, n: number) {
  if (!owner || !Number.isSafeInteger(n) || n < 1) throw new DomainError('原生事项身份无效')
  const existing = mappedItem(db, owner, n)
  const occupied = db.one('SELECT id FROM tickets WHERE id=? UNION SELECT id FROM native WHERE id=?', n, n)
  const item =
    existing ??
    (occupied
      ? Number(
          db.one(
            'SELECT max(id) AS last FROM (SELECT max(id) id FROM tickets UNION ALL SELECT max(id) FROM native)',
          )?.last,
        ) + 1
      : n)
  if (!Number.isSafeInteger(item) || item < 1) throw new DomainError('本地事项编号无效')
  db.put(key(owner, n), item)
  return item
}
