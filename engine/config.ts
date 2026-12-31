import { readFileSync, lstatSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  type Row,
  type Ticket,
  type Paths,
  type Store,
  digest,
  entries,
  values,
  canonicalJson,
} from './store'
import { createHash } from 'node:crypto'
import { configMessage, type ConfigCode } from './config-errors'
export class Invalid extends Error {
  constructor(
    readonly code: ConfigCode,
    readonly item?: number,
  ) {
    super(configMessage(code, 'zh', item))
  }
}
export function requireValid(cond: unknown, code: ConfigCode, item?: number): asserts cond {
  if (!cond) throw new Invalid(code, item)
}
export const names = ['projects', 'environments', 'account-pools'] as const
export type Files = Record<(typeof names)[number], Buffer | null>
export type Config = Record<(typeof names)[number], Row>
export interface State {
  tickets: Ticket[]
  held: Row
  meta: Row
}
export const disabled = 'podweft-disabled'
export const part = /^[a-z0-9][a-z0-9_.-]{0,63}$/
// Use locale-independent case folding for the coordinator's shared login IDs.
// Lowercase each code point separately to avoid producing a final sigma.
export const fold = (s: string) =>
  Array.from(s, (c) => (c === 'ı' ? c : c === 'ẞ' ? 'ss' : c.toUpperCase().toLowerCase())).join('')
export const slot = (site: string, user: string) => digest(site + '\0' + fold(user))
export const identity = (domain: string, user: string) =>
  'account:' + domain + '/id-' + slot(domain, user).slice(0, 24)
export function cleanUrl(s: unknown) {
  if (typeof s !== 'string' || !/^https?:\/\/[^/?#\\@]+(?:\/[^?#\\]*)?$/i.test(s) || /\s/.test(s)) return ''
  try {
    const u = new URL(s)
    return u.hostname && !u.username && !u.password && u.port !== '0' ? s : ''
  } catch {
    return ''
  }
}
export function canonical(name: string) {
  requireValid(typeof name === 'string', 'pool_name')
  if (!name.includes('://')) {
    const list = name.split('/')
    requireValid(list.length === 5 && list.every((v) => part.test(v)), 'pool_id')
    return name
  }
  requireValid(cleanUrl(name) && /^https?:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(name), 'site_origin')
  return new URL(name).origin
}
export function inventory(doc: Row) {
  const sites = new Map<string, string[]>(),
    domain = doc.authDomain
  requireValid(
    Object.keys(doc).every((k) => k === 'authDomain' || k === 'pools') &&
      (!Object.hasOwn(doc, 'authDomain') || (typeof domain === 'string' && part.test(domain))),
    'pool_config',
  )
  for (const [raw, items] of entries(doc.pools)) {
    const site = canonical(raw),
      web = site.includes('://'),
      prefix = site.split('/')[0]
    requireValid(!sites.has(site) && Array.isArray(items), 'pool_layout')
    requireValid(web ? !!domain : domain !== prefix, 'pool_domain')
    const ids = items.map((pair: unknown) => {
      requireValid(typeof pair === 'string', 'login_format')
      if (!web) {
        requireValid(part.test(pair), 'account_id')
        return 'account:' + prefix + '/' + pair
      }
      const i = pair.indexOf('/'),
        user = pair.slice(0, i)
      requireValid(
        i > 0 && i < pair.length - 1 && user.trim() === user && !/[\x00-\x1f]/.test(pair),
        'login_format',
      )
      return identity(domain, user)
    })
    requireValid(new Set(ids).size === ids.length, 'account_duplicate')
    sites.set(site, ids)
  }
  return sites
}
export function busy(tickets: Ticket[]) {
  const used = new Map<string, { t: Ticket; j: Row }>()
  for (const t of tickets)
    for (const bag of [t.jobs, t.checkStop, t.handoffs])
      for (const j of values(bag)) {
        for (const r of [...(j.resources || []), j.account])
          if (r?.startsWith('account:')) used.set(r, { t, j })
      }
  return used
}
export function bytes(p: Paths): Files {
  let base: string | undefined
  return Object.fromEntries(
    names.map((k) => {
      const f = join(p.base, k + '.json'),
        st = lstatSync(f, { throwIfNoEntry: false })
      if (!st) return [k, null]
      base ??= realpathSync.native(p.base)
      requireValid(
        st.isFile() && !st.isSymbolicLink() && dirname(realpathSync.native(f)) === base,
        'config_redirect',
      )
      return [k, readFileSync(f)]
    }),
  ) as Files
}
// Detect repeated JSON object keys before JSON.parse could silently discard a pool.
export function decodeConfig(raw: Buffer | null): Row {
  if (!raw) return {}
  try {
    const s = raw.toString('utf8').replace(/^\uFEFF/, '')
    const doc = JSON.parse(s)
    const stack: Set<string>[] = []
    for (const m of s.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
      const token = m[0]
      if (token === '{') stack.push(new Set())
      else if (token === '}') stack.pop()
      else if (token.endsWith(':')) {
        const k = JSON.parse(token.slice(0, -1)),
          keys = stack.at(-1)!
        requireValid(!keys.has(k) && k !== '__proto__', 'config_keys')
        keys.add(k)
      }
    }
    requireValid(doc && typeof doc === 'object' && !Array.isArray(doc), 'config_object')
    return doc
  } catch (e) {
    if (e instanceof Invalid) throw e
    throw new Invalid('config_format')
  }
}
export const config = (raw: Files) =>
  Object.fromEntries(names.map((k) => [k, decodeConfig(raw[k])])) as Config
export function resources(db?: Store): State {
  if (!db) return { tickets: [], held: {}, meta: {} }
  const held = Object.fromEntries(
    db
      .all("SELECT name,data FROM config WHERE name GLOB 'hold:account:*'")
      .map((r) => [r.name.slice(5), JSON.parse(r.data)]),
  )
  const meta = JSON.parse(db.one("SELECT data FROM config WHERE name='podweft:resources'")?.data || '{}')
  return { tickets: db.tickets(), held, meta }
}
export function revision(raw: Files, s: State) {
  const hash = createHash('sha256')
  for (const k of names) hash.update(raw[k] || '')
  return hash.update(canonicalJson([s.meta, s.held])).digest('hex')
}
export function envView(key: string, v: Row, systems: Row): Row {
  const out: Row = {
    key,
    entry: cleanUrl(v.entry),
    services: (v.services || []).join(', '),
    projects: (v.projects || []).join(', '),
    nginx: v.nginx || '',
    fallback: cleanUrl(v.fallback),
    note: v.note || '',
  }
  for (const k of ['jenkins', 'k8s', 'nacos']) {
    const s = v.systems?.[k] || {},
      site = systems[s.site] || {}
    out[k] = cleanUrl(site.url)
    if (k === 'jenkins')
      Object.assign(out, {
        front: s.jobs?.frontend || '',
        back: s.jobs?.backend || '',
        branchParameter: s.branchParameter || '',
      })
    if (k === 'k8s')
      Object.assign(out, {
        cluster: site.cluster || '',
        workspace: site.workspace || '',
        ns: s.namespace || '',
        kproject: s.project || '',
        deployFront: s.workloads?.frontend || '',
        deployBack: s.workloads?.backend || '',
      })
    if (k === 'nacos')
      Object.assign(out, {
        space: s.namespace || '',
        group: s.group || '',
        dataIds: (s.dataIds || []).join(', '),
      })
  }
  return out
}
