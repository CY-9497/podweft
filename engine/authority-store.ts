import { address, nativeNumber, nativeOwner, legacyOwner } from './native-address'
import { existsSync } from 'node:fs'
import { cardPath, liveItem } from '../host/items'
import { type Store, type Paths, withDb, uid, iso } from './store'
import { LEAD, ROLES } from './labels'
import { authorityView, validAuthority, preset, type Authority, type AuthorityPolicy } from './authority'
import { CLOSED } from './queue-policy'

import { roleKey } from './role-binding'
import { policyRow, putPolicy } from './team-scope'
const key = 'podweft:authority'
type Published = { revision: number; team?: string; roles: Record<string, Authority> }
interface Config {
  version: number
  settings: {
    teams: string[]
    templates: { roles: { name: string; roleKey?: string; on: boolean; authority?: Authority }[] }[]
  }
}
export interface Publish {
  version: number
  team: number
  revision: number
  enabled?: boolean
  confirmed: true
}
export interface Override {
  item: number
  revision: number
  version: number
  authority: Authority | null
  confirmed: true
}
export type ErrorCode = 'missing' | 'stale' | 'closed' | 'invalid'
export interface TeamStatus extends Published {
  error?: ErrorCode
}
function published(db: Store, team?: string): Published {
  return policyRow<Published>(db, key, team) ?? { revision: 0, roles: {} }
}
// A ticket inherits one immutable copy. Switching the team in the panel
// or editing a template cannot silently change the executing coordinator.
export function snapshotAuthority(db: Store, team?: string): AuthorityPolicy {
  const current = published(db, team)
  return { revision: 0, roles: current.roles, ...(current.team ? { team: current.team } : {}) }
}
export function teamAuthority(file: string, config?: Config, input?: Publish, selected?: string): TeamStatus {
  if (!existsSync(file)) return { revision: 0, roles: {}, error: 'missing' }
  return withDb(
    file,
    (db) => {
      const old = published(db, input ? config?.settings.teams[input.team] : selected)
      if (!input) return old
      if (
        input.confirmed !== true ||
        input.revision !== old.revision ||
        !config ||
        config.version !== input.version
      )
        return { ...old, error: 'stale' }
      const team = config.settings.teams[input.team],
        template = config.settings.templates[input.team]
      const roles: Record<string, Authority> = {}
      const invalid: TeamStatus = { ...old, error: 'invalid' }
      if (
        !Number.isSafeInteger(input.team) ||
        !template ||
        typeof team !== 'string' ||
        !team.trim() ||
        (input.enabled !== undefined && typeof input.enabled !== 'boolean')
      )
        return invalid
      if (input.enabled !== false) {
        for (const r of template.roles) {
          const fn = roleKey(r)
          if (!ROLES.has(fn) || r.on !== true) continue
          const a = r.authority === undefined ? preset(0) : r.authority
          if (Object.hasOwn(roles, fn) || !validAuthority(a, fn)) return invalid
          roles[fn] = { level: a.level, scopes: a.scopes }
        }
        if (!roles[LEAD]) return invalid
      }
      const next = { revision: old.revision + 1, roles, ...(input.enabled === false ? {} : { team }) }
      putPolicy(db, key, team, next)
      return next
    },
    input ? 'write' : 'read',
  )
}

function nativeClosed(p: Paths, db: Store, item: number) {
  const ticket = address(db, item)
  const owner = nativeOwner(ticket) ?? legacyOwner(db)
  const mirror = db.has('native')
    ? db.one("SELECT version,json_extract(data,'$.status') as status FROM native WHERE id=?", item)
    : null
  let status = mirror?.status
  const cache = cardPath(p.cache)
  if (owner && existsSync(cache)) {
    const live = withDb(cache, (c) => liveItem(c, owner, nativeNumber(ticket)))
    if (live && live.version >= (mirror?.version ?? 0)) status = live.status
  }
  return CLOSED.has(status) || status === 'cancelled'
}
export function ticketAuthority(
  p: Paths,
  input: Override,
): ReturnType<typeof authorityView> | { error: ErrorCode } {
  if (!existsSync(p.db)) return { error: 'missing' }
  const { item, authority } = input
  if (
    input.confirmed !== true ||
    !Number.isSafeInteger(item) ||
    item <= 0 ||
    (authority !== null && !validAuthority(authority))
  )
    return { error: 'invalid' }
  return withDb(
    p.db,
    (db) => {
      const row = db.one(
        "SELECT json_extract(data,'$.authority') AS policy,json_extract(data,'$.version') AS version,json_extract(data,'$.stage') AS stage FROM tickets WHERE id=?",
        item,
      )
      if (!row || !Number.isSafeInteger(row.version) || CLOSED.has(row.stage) || nativeClosed(p, db, item))
        return { error: 'closed' as const }
      const policy: AuthorityPolicy = row.policy ? JSON.parse(row.policy) : { revision: 0, roles: {} }
      if (row.version !== input.version || policy.revision !== input.revision)
        return { error: 'stale' as const }
      if (authority) policy.override = { level: authority.level, scopes: authority.scopes, source: 'ticket' }
      else delete policy.override
      policy.revision++
      // Change this one property, avoiding a round trip of FILETIME or business revisions.
      db.run(
        "UPDATE tickets SET data=json_set(data,'$.authority',json(?)) WHERE id=?",
        JSON.stringify(policy),
        item,
      )
      const view = authorityView(policy, true)
      const event = uid(),
        data = {
          event,
          item,
          version: row.version,
          op: 'authority',
          level: view.level,
          scopes: view.scopes,
          source: authority ? 'ticket' : view.source,
          note: authority ? '本次需求单独设置，后续决策生效' : '已恢复受理时的授权',
          revision: policy.revision,
        }
      db.run('INSERT INTO events VALUES(?,?,?,?)', event, item, iso(), JSON.stringify(data))
      return view
    },
    'write',
  )
}
