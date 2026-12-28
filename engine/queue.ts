import { type Store, type Ticket, type Row, entries, values, any, uid, canonicalJson } from './store'
import { type State, type Config, inventory } from './config'
import { resolve } from 'node:path'

export type Destination = {
  item: number
  job: string
  version?: number
  coordinatorChat?: string
  step?: 'integrate' | 'workspace'
}
export function mirror(db: Store, id: number): Row | undefined {
  if (!db.has('native')) return
  const row = db.one('SELECT data,version FROM native WHERE id=?', id)
  if (row) return { ...JSON.parse(row.data), nativeVersion: row.version }
}
export const overlap = (a: string, b: string) => {
  if (a.startsWith('service-read:') && b.startsWith('service-read:')) return false
  a = a.replace(/^service-read:/, 'service:')
  b = b.replace(/^service-read:/, 'service:')
  return a === b || a.startsWith(b + '/') || b.startsWith(a + '/')
}
function allowed(db: Store, t: Ticket, all: Map<number, Ticket>) {
  if (['done', 'canceled', 'blocked', 'paused', 'decision'].includes(t.stage)) return false
  if (
    t.dependsOn?.some((id: number) => {
      const d = all.get(id)
      return (
        d?.stage !== 'done' ||
        any(d.reportedFailures) ||
        d.externalClosure ||
        t.dependencyVersions?.[id] !== d.version
      )
    })
  )
    return false
  const m = mirror(db, t.item)
  if (!m) return true
  if (
    (m.chat && t.coordinatorChat && t.coordinatorChat !== m.chat) ||
    m.title !== t.title ||
    ['canceled', 'done', 'needs-you', 'paused'].includes(m.status)
  )
    return false
  if (m.status === 'planned' && (t.startedNative || t.nativeVersion < m.nativeVersion)) return false
  return m.status !== 'waiting' || [t.slotWait, t.accountWait, t.workspaceWait, t.waitingGrant].some(any)
}
// Only compute availability. Actual grants remain with the coordinator.
export function available(db: Store, cfg: Config, { tickets, held }: State): Destination[] {
  const policy = { maxExecutors: 3, agingMinutes: 30, ...cfg.projects.policy }
  const all = new Map(tickets.map((t) => [t.item, t])),
    now = Date.now() / 1000
  const running = tickets.flatMap((t) => values(t.jobs).map((j) => j.resources || []))
  let slots = policy.maxExecutors - running.length
  const busy: string[][] = [
    ...running,
    ...tickets.flatMap((t) =>
      values(t.checkStop).map((j) => (j.resources || []).filter((r: string) => !/^slot:|^account:/.test(r))),
    ),
    ...tickets.filter((t) => t.opsRunning).map((t) => t.opsRunning.resources),
  ]
  const candidates = tickets.filter(
    (t) => (t.slotWait || t.accountWait || t.workspaceWait || t.stage === 'integrate') && allowed(db, t, all),
  )
  const waits = candidates
    .filter((t) => !any(t.checkStop) && !t.recoveryLimit)
    .flatMap((t) =>
      entries({ ...t.slotWait, ...t.accountWait }).map(([job, w]) => {
        const rank = Math.max(
          0,
          Number(t.priority?.[1] || 0) -
            Math.floor(Math.max(0, now - (w.since ?? now)) / (60 * policy.agingMinutes)),
        )
        return { t, job, w, rank }
      }),
    )
    .sort(
      (a, b) =>
        Number(!!a.w.deferred) - Number(!!b.w.deferred) ||
        a.rank - b.rank ||
        (a.w.since || 0) - (b.w.since || 0) ||
        a.t.item - b.t.item ||
        (a.job < b.job ? -1 : 1),
    )
  const ready: Destination[] = []
  let pools: Map<string, string[]> | undefined
  for (const { t, job, w } of waits) {
    if (slots <= 0) break
    const resources = [...w.resources]
    if (w.pool) {
      pools ??= inventory(cfg['account-pools'])
      const free = pools.get(w.pool)?.find((k) => !held[k] && !busy.some((set) => set.includes(k)))
      if (!free) continue
      resources.push(free)
    }
    if (resources.some((a) => busy.some((set) => set.some((b) => overlap(a, b))))) continue
    busy.push(resources)
    slots--
    ready.push({ item: t.item, job, version: t.version, coordinatorChat: t.coordinatorChat })
  }
  candidates.sort(
    (a, b) =>
      String(a.priority ?? '').localeCompare(b.priority ?? '') ||
      String(a.created ?? '').localeCompare(b.created ?? '') ||
      a.item - b.item,
  )
  const seen = new Set<string>()
  for (const step of ['integrate', 'workspace'] as const)
    for (const t of candidates) {
      const pid = t.projectId,
        root = cfg.projects.projects?.[pid]?.root
      if (!root || seen.has(pid) || (step === 'integrate' ? t.stage !== 'integrate' : !t.workspaceWait))
        continue
      const holders = tickets.filter(
        (o) =>
          o.item !== t.item &&
          o.projectId === pid &&
          o.workspace?.mode !== 'runtime' &&
          (o.integrationOwner ||
            (o.workspace?.path && resolve(o.workspace.path) === resolve(root) && !o.workspace.removed)) &&
          (!['done', 'canceled'].includes(o.stage) || any(o.jobs) || any(o.checkStop)),
      )
      if (
        holders.length &&
        (step !== 'workspace' ||
          t.workspaceWait.mode !== 'read' ||
          holders.some((o) => o.workspace?.mode === 'write'))
      )
        continue
      seen.add(pid)
      ready.push({ item: t.item, version: t.version, job: step, step, coordinatorChat: t.coordinatorChat })
    }
  return ready
}
export const pending = (db: Store): Row[] =>
  db.all("SELECT data FROM config WHERE name LIKE 'wake:%'").map((r) => JSON.parse(r.data))
export function notifications(db: Store, before: Destination[], after: Destination[]) {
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
    if (!target.coordinatorChat || keys.has(canonicalJson(target))) continue
    const id = uid()
    db.put('wake:' + id, { id, target, status: 'pending', since: Date.now() / 1000 })
    wake.push(target)
  }
  return wake
}
