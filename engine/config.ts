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
export class Invalid extends Error {}
export function requireValid(cond: unknown, reason: string): asserts cond {
  if (!cond) throw new Invalid(reason)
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
  requireValid(typeof name === 'string', '账号池名称无效')
  if (!name.includes('://')) {
    const list = name.split('/')
    requireValid(list.length === 5 && list.every((v) => part.test(v)), '账号池代号无效')
    return name
  }
  requireValid(
    cleanUrl(name) && /^https?:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(name),
    '站点应为 HTTP(S) 根地址，不含登录信息、路径或参数',
  )
  return new URL(name).origin
}
export function inventory(doc: Row) {
  const sites = new Map<string, string[]>(),
    domain = doc.authDomain
  requireValid(
    Object.keys(doc).every((k) => k === 'authDomain' || k === 'pools') &&
      (!Object.hasOwn(doc, 'authDomain') || (typeof domain === 'string' && part.test(domain))),
    '请检查 pools 或 authDomain 配置',
  )
  for (const [raw, items] of entries(doc.pools)) {
    const site = canonical(raw),
      web = site.includes('://'),
      prefix = site.split('/')[0]
    requireValid(!sites.has(site) && Array.isArray(items), '站点或分组重复，或账号池格式异常')
    requireValid(web ? !!domain : domain !== prefix, '请检查资源池的统一认证域')
    const ids = items.map((pair: unknown) => {
      requireValid(typeof pair === 'string', '登录资料格式异常，未保存')
      if (!web) {
        requireValid(part.test(pair), '账号代号无效')
        return 'account:' + prefix + '/' + pair
      }
      const i = pair.indexOf('/'),
        user = pair.slice(0, i)
      requireValid(
        i > 0 && i < pair.length - 1 && user.trim() === user && !/[\x00-\x1f]/.test(pair),
        '登录资料格式异常，未保存',
      )
      return identity(domain, user)
    })
    requireValid(new Set(ids).size === ids.length, '同一池中不能重复登记账号')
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
  return Object.fromEntries(
    names.map((k) => {
      const f = join(p.base, k + '.json'),
        st = lstatSync(f, { throwIfNoEntry: false })
      if (!st) return [k, null]
      requireValid(
        st.isFile() && !st.isSymbolicLink() && dirname(realpathSync(f)) === realpathSync(p.base),
        '配置路径已重定向，未写入',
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
        requireValid(!keys.has(k) && k !== '__proto__', '配置文件包含重复或无效字段')
        keys.add(k)
      }
    }
    requireValid(doc && typeof doc === 'object' && !Array.isArray(doc), '配置文件应为对象')
    return doc
  } catch (e) {
    if (e instanceof Invalid) throw e
    throw new Invalid('请核对本机配置文件格式')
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
