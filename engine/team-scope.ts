import { customRole, conflict, type RoleBinding } from './binding-policy'
import { DomainError } from './domain-error'
import { existsSync } from 'node:fs'
import { withDb, type Store } from './store'
import { LEAD, ROLES } from './labels'
import { matchesBinding, roleKey, type TeamScope, type Binding } from './role-binding'
const implicitKey = 'podweft:implicit-team'
const defaultKey = 'podweft:default-team'
const key = (team: string) => 'podweft:bindings:' + team
type Settings = {
  version: number
  settings: {
    teams: string[]
    templates: {
      teamId?: string
      general?: boolean
      tags?: string[]
      roles: (RoleBinding & { skills?: string[] })[]
    }[]
  }
}
type Publication = { team: number; version: number; confirmed: true; revision: number; makeDefault?: boolean }
interface TeamStatus {
  scope?: TeamScope
  revision: number
  defaultTeam?: string
  error?: 'invalid' | 'missing' | 'stale' | 'conflict' | 'lead' | 'entry' | 'independent' | 'shared'
}
function get(db: Store, k: string) {
  return db.one('SELECT data FROM config WHERE name=?', k)?.data
}
export function defaultTeam(db: Store): string | undefined {
  const data = get(db, defaultKey)
  return data ? JSON.parse(data) : undefined
}
function status(db: Store, name: string): TeamStatus {
  const data = get(db, key(name)),
    scope: TeamScope | undefined = data ? JSON.parse(data) : undefined
  const current = defaultTeam(db)
  return {
    revision: scope?.revision ?? 0,
    ...(scope ? { scope } : {}),
    ...(current ? { defaultTeam: current } : {}),
  }
}
export function teamSettings(file: string, name: string): TeamStatus {
  return existsSync(file) ? withDb(file, (db) => status(db, name)) : { revision: 0, error: 'missing' }
}
export function publishedTeams(db: Store): TeamScope[] {
  return db.all("SELECT data FROM config WHERE name LIKE 'podweft:bindings:%'").map((r) => JSON.parse(r.data))
}
export function resolveEntry(db: Store, owner: string | undefined, requested?: string) {
  if (!owner) return resolveTeam(db, requested)
  const choices = publishedTeams(db).filter((t) => t.bots[LEAD]?.id === owner)
  if (!requested && !choices.length && !defaultTeam(db) && get(db, 'bot') === owner) return
  const name = requested ?? (choices.length === 1 ? choices[0].team : defaultTeam(db))
  const selected = choices.find((s) => s.team === name)
  if (!selected) throw new DomainError('请从对应团队的入口 Bot 受理，多个团队共用时明确团队名称')
  return selected
}
export function publishTeam(
  file: string,
  config: Settings | undefined,
  input: Publication,
  bots: (Binding & { paused?: boolean })[],
): TeamStatus {
  if (!existsSync(file)) return { revision: 0, error: 'missing' }
  if (
    !config ||
    input.confirmed !== true ||
    input.version !== config.version ||
    !Number.isSafeInteger(input.team)
  )
    return { revision: 0, error: 'stale' }
  const team = config.settings.teams[input.team],
    roles = config.settings.templates[input.team]?.roles
  if (!team?.trim() || !Array.isArray(roles) || config.settings.teams.filter((x) => x === team).length !== 1)
    return { revision: 0, error: 'invalid' }
  return withDb<TeamStatus>(
    file,
    (db) => {
      const old = status(db, team)
      if (old.revision !== input.revision) return { ...old, error: 'stale' }
      const bindings: TeamScope['bots'] = {}
      const other = publishedTeams(db).filter((t) => t.team !== team)
      const running = db
        .all(
          "SELECT DISTINCT json_extract(data,'$.teamScope') scope FROM tickets WHERE json_extract(data,'$.stage') NOT IN ('done','canceled') AND json_extract(data,'$.teamScope') IS NOT NULL",
        )
        .map((r): TeamScope => JSON.parse(r.scope))
      const rolesInUse = [...other, ...running].flatMap((s) =>
        Object.entries(s.bots).map(([name, b]) => ({ name, bot: b.id, on: true })),
      )
      const drafts = config.settings.templates.flatMap((t, i) => (i === input.team ? [] : (t.roles ?? [])))
      const legacy = get(db, 'bot')
      if (
        legacy &&
        db.one(
          "SELECT 1 FROM tickets WHERE json_extract(data,'$.teamScope') IS NULL AND json_extract(data,'$.stage') NOT IN ('done','canceled') LIMIT 1",
        )
      )
        rolesInUse.push({ name: LEAD, bot: legacy, on: true })
      for (const r of roles) {
        const issue = conflict(r, roles, true) ?? conflict(r, drafts, false) ?? conflict(r, rolesInUse, false)
        if (issue) return { ...old, error: issue }
      }
      const { teamId, tags, general } = config.settings.templates[input.team]
      const capabilities: Record<string, string[]> = {}
      for (const role of roles) {
        if (!role.on || !role.bot) continue
        const fn = roleKey(role)
        if (general && fn !== LEAD && (!customRole(fn) || role.roleKey !== 'custom'))
          return { ...old, error: 'invalid' }
        if (!ROLES.has(fn) && !general) continue
        if (general) capabilities[fn] = role.skills ?? []
        const bot = bots.find((b) => b.id === role.bot)
        if (!bot?.id || !bot.name || !matchesBinding(bots, bot.name, bot.id) || Object.hasOwn(bindings, fn))
          return { ...old, error: 'conflict' }
        if (fn === LEAD && role.id && role.id !== 'r0') return { ...old, error: 'lead' }
        bindings[fn] = { id: bot.id, name: bot.name }
      }
      if (!bindings[LEAD]) return { ...old, error: 'lead' }
      const scope = {
        team,
        ...(general ? { general: true, capabilities } : {}),
        ...(teamId ? { teamId } : {}),
        ...(tags?.length ? { tags } : {}),
        bots: bindings,
        revision: old.revision + 1,
      }
      db.put(key(team), scope)
      if (!old.defaultTeam || input.makeDefault === true) db.put(defaultKey, team)
      return status(db, team)
    },
    'write',
  )
}
export function resolveTeam(db: Store, requested?: string) {
  const name = requested ?? defaultTeam(db)
  if (name === undefined) return
  if (typeof name !== 'string' || !name.trim()) throw new DomainError('团队名称无效')
  const scope = status(db, name).scope
  if (!scope) throw new DomainError('请先在 Podweft 发布目标团队的岗位绑定')
  return scope
}
// Read pre-upgrade global settings only when their original owner matches.
// A disabled record is a tombstone; it must not resurrect the legacy setting.
export function policyRow<T extends { team?: string; active?: { team?: string } | null }>(
  db: Store,
  base: string,
  team?: string,
): T | undefined {
  const implicit = get(db, implicitKey)
  const name = team ?? defaultTeam(db) ?? (implicit ? JSON.parse(implicit) : undefined)
  if (name) {
    const row = get(db, base + ':' + name)
    if (row) return JSON.parse(row)
  }
  const old = get(db, base)
  if (!old) return
  const value: T = JSON.parse(old)
  if (!name || name === (value.team ?? value.active?.team)) return value
}
export function putPolicy(db: Store, base: string, team: string, value: unknown) {
  db.put(base + ':' + team, value)
  // Single-team installations without published bindings keep their original entry point.
  if (!defaultTeam(db) && !get(db, implicitKey)) db.put(implicitKey, team)
}
