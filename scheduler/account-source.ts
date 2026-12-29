import { Store } from '../engine/store'
import { decodeLedger } from '../engine/codec'
import { canonical as canonicalSite, inventory as validateInventory, Invalid } from '../engine/config'

import * as R from './runtime'

export function canonical(name: string) {
  try {
    return canonicalSite(name)
  } catch (e) {
    throw new R.ValueError(e instanceof Invalid ? e.message : '账号池名称无效')
  }
}
type Login = { origin: string; user: string; password: string }
export function load(
  db: R.Connection,
  requested?: readonly [string, string],
): [Record<string, string[]>, Login | null] {
  const path = R.joinPath(
    R.Path(db.execute('PRAGMA database_list').fetchone()[2]).parent,
    'account-pools.json',
  )
  if (!path.exists()) return [{}, null]
  try {
    const doc = R.readUnique(path.read_text({ encoding: 'utf-8-sig' }))
    if (!doc || !R.isKind(doc.pools, 'dict')) throw new Invalid('请检查 pools 或 authDomain 配置')
    const sites = validateInventory(doc)
    let selected: Login | null = null
    if (requested) {
      const [site, alias] = requested
      const index = sites.get(site)?.indexOf(alias) ?? -1
      if (index !== -1 && site.includes('://')) {
        const key = Object.keys(doc.pools).find((k) => canonicalSite(k) === site)!
        const pair: string = doc.pools[key][index]
        const split = pair.indexOf('/')
        selected = { origin: site, user: pair.slice(0, split), password: pair.slice(split + 1) }
      }
    }
    return [Object.fromEntries(sites), selected]
  } catch (e) {
    throw new R.ValueError(e instanceof Invalid ? e.message : '请核对 account-pools.json 格式和可读性')
  }
}
export const inventory = (db: R.Connection) => load(db)[0]
export function assigned_login(db: R.Connection, job: { accountPool?: string; account?: string }) {
  if (!job.accountPool?.includes('://')) return null
  const [, login] = load(db, [job.accountPool, job.account ?? ''])
  if (!login) throw new R.ValueError('已分配账号发生变更，请重新核对派工')
  return login
}

export function holds(db: R.Connection) {
  const records = new Store(db.db).all("SELECT name,data FROM config WHERE name GLOB 'hold:account:*'")
  return Object.fromEntries(
    records.map(
      (row) =>
        [row.name.slice(5), decodeLedger<{ event: string; item: number; reason: string }>(row.data)] as const,
    ),
  )
}
