import { decodeLedger } from '../engine/codec'
import {
  canonical as canonicalSite,
  inventory as validateInventory,
  Invalid,
  decodeConfig,
} from '../engine/config'

import { ValueError, Path, joinPath, isKind, type Connection } from './runtime'

export function canonical(name: string) {
  try {
    return canonicalSite(name)
  } catch (e) {
    if (e instanceof Invalid) throw e
    throw new ValueError('账号池名称无效', 'config_invalid')
  }
}
type Login = { origin: string; user: string; password: string }
export function load(
  db: Connection,
  requested?: readonly [string, string],
): [Record<string, string[]>, Login | null] {
  const path = joinPath(Path(db.filename).resolve().parent, 'account-pools.json')
  if (!path.exists()) return [{}, null]
  try {
    const doc = decodeConfig(path.readBytes())
    if (!doc || !isKind(doc.pools, 'dict')) throw new Invalid('pool_config')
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
    if (e instanceof Invalid) throw e
    throw new ValueError('请核对 account-pools.json 格式和可读性', 'config_invalid')
  }
}
export const inventory = (db: Connection) => load(db)[0]
export function assigned_login(db: Connection, job: { accountPool?: string; account?: string }) {
  if (!job.accountPool?.includes('://')) return null
  const [, login] = load(db, [job.accountPool, job.account ?? ''])
  if (!login) throw new ValueError('已分配账号发生变更，请重新核对派工')
  return login
}

export function holds(db: Connection) {
  const records = db.all("SELECT name,data FROM config WHERE name GLOB 'hold:account:*'")
  return Object.fromEntries(
    records.map(
      (row) =>
        [row.name.slice(5), decodeLedger<{ event: string; item: number; reason: string }>(row.data)] as const,
    ),
  )
}
