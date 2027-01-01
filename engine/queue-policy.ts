import { itemStatus } from '../host/item-status'
import { resolve } from 'node:path'
import type { Destination, NativeCard, QueueInput, QueueTicket, Reservation } from './model'
import { overlap, selectAccounts, slotCost } from './resource-policy'

export const HOLD = new Set(['blocked', 'paused', 'decision'])
export const CLOSED = new Set(['done', 'canceled'])
const occupied = (v: unknown) => (v && typeof v === 'object' ? !!Object.keys(v).length : !!v)
type Aliases = ReadonlyMap<string, string>
function pathKey(path: string, aliases?: Aliases) {
  const absolute = resolve(aliases?.get(path) ?? path)
  if (process.platform === 'darwin') return absolute.normalize().toLowerCase()
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute
}
const compare = (a = '', b = '') => (a < b ? -1 : a > b ? 1 : 0)
export function permits(t: QueueTicket, card?: NativeCard) {
  if (!card || !occupied(card)) return true
  const status = itemStatus(card.status ?? '')
  if (card.chat && t.coordinatorChat && t.coordinatorChat !== card.chat) return false
  if (!status || card.title !== t.title || ['canceled', 'done', 'needs-you', 'paused'].includes(status))
    return false
  if (
    status === 'planned' &&
    (t.startedNative || (t.nativeVersion ?? card.nativeVersion ?? 0) < (card.nativeVersion ?? 0))
  )
    return false
  return status !== 'waiting' || [t.slotWait, t.accountWait, t.workspaceWait, t.waitingGrant].some(occupied)
}
export function unmet(t: QueueTicket, all: ReadonlyMap<number, QueueTicket>) {
  return (t.dependsOn ?? []).filter((id) => {
    const d = all.get(id)
    return (
      d?.stage !== 'done' ||
      d.version == null ||
      occupied(d.reportedFailures) ||
      occupied(d.phaseIssues) ||
      !!d.externalClosure ||
      t.dependencyVersions?.[id] !== d.version
    )
  })
}
// A stopped process can still own files or services until reconciled. It no
// longer consumes a running slot; quarantined identities have separate holds.
export function fences(data: readonly QueueTicket[]) {
  return data.flatMap((t) =>
    Object.values(t.checkStop ?? {}).map((j) =>
      (j.resources ?? []).filter((r) => !/^slot:|^account:/.test(r)),
    ),
  )
}
export function workspaceOwners(
  t: QueueTicket,
  data: readonly QueueTicket[],
  root: string,
  aliases?: Aliases,
) {
  const key = pathKey(root, aliases)
  return data.filter(
    (o) =>
      o.item !== t.item &&
      o.projectId === t.projectId &&
      o.workspace?.mode !== 'runtime' &&
      (occupied(o.integrationOwner) ||
        (o.workspace?.path && !o.workspace.removed && pathKey(o.workspace.path, aliases) === key)) &&
      (!CLOSED.has(o.stage) || occupied(o.jobs) || occupied(o.checkStop)),
  )
}
export const queued = (t: QueueTicket) =>
  !!(t.slotWait || t.accountWait || t.workspaceWait || t.stage === 'integrate')
// Both adapters provide a consistent snapshot. This function never grants a
// lease, writes a ticket, queries SQLite, reloads a file or reads the clock.
export function planQueue(
  { tickets, projects, native, now, held, inventory, request }: QueueInput,
  aliases?: Aliases,
) {
  const policy = { maxExecutors: 3, agingMinutes: 30, ...projects.policy }
  const all = new Map(tickets.map((t) => [t.item, t]))
  const running = tickets.flatMap((t) => Object.values(t.jobs ?? {}).map((j) => j.resources ?? []))
  let slots = policy.maxExecutors - running.length
  const busy = [
    ...running,
    ...fences(tickets),
    ...tickets.flatMap((t) => (t.opsRunning?.resources ? [t.opsRunning.resources] : [])),
  ]
  const candidates = tickets.filter(
    (t) =>
      (queued(t) || request?.[0] === t.item) &&
      !HOLD.has(t.stage) &&
      !CLOSED.has(t.stage) &&
      permits(t, native.get(t.item)) &&
      !unmet(t, all).length,
  )
  const waits = candidates
    .filter((t) => !occupied(t.checkStop) && !occupied(t.recoveryLimit))
    .flatMap((t) => {
      const jobs = { ...t.slotWait, ...t.accountWait }
      if (request?.[0] === t.item && !Object.hasOwn(jobs, request[1])) jobs[request[1]] = request[2]
      return Object.entries(jobs).map(([job, w]) => {
        const age = Math.max(0, now - (w.since ?? now))
        const rank = Math.max(0, Number(t.priority?.[1] || 0) - Math.floor(age / (60 * policy.agingMinutes)))
        return { job, w, t, rank }
      })
    })
    .sort(
      (a, b) =>
        Number(!!a.w.deferred) - Number(!!b.w.deferred) ||
        a.rank - b.rank ||
        (a.w.since ?? 0) - (b.w.since ?? 0) ||
        a.t.item - b.t.item ||
        compare(a.job, b.job),
    )
  const grants: Reservation[] = []
  for (const { job, w, t } of waits) {
    const cost = slotCost(w, t.jobs)
    if (cost && slots <= 0) continue
    const resources = [...w.resources]
    let account: Reservation[1] = null
    if (w.pool) {
      const ids = selectAccounts(inventory.get(w.pool) ?? [], held, busy, w.accountCount)
      if (!ids) continue
      resources.push(...ids)
      account = ids.length === 1 ? ids[0] : ids
    }
    if (resources.some((a) => busy.some((group) => group.some((b) => overlap(a, b))))) continue
    busy.push(resources)
    slots -= cost
    grants.push([{ item: t.item, job, version: t.version, coordinatorChat: t.coordinatorChat }, account])
  }
  const ready: Destination[] = grants.map(([target]) => target)
  // Final integration takes the project lane before any new workspace lease.
  const seen = new Set<string>()
  candidates.sort(
    (a, b) => compare(a.priority, b.priority) || compare(a.created, b.created) || a.item - b.item,
  )
  for (const step of ['integrate', 'workspace'] as const)
    for (const t of candidates) {
      const id = t.projectId,
        root = id && projects.projects?.[id]?.root
      if (!id || !root || seen.has(id) || (step === 'integrate' ? t.stage !== 'integrate' : !t.workspaceWait))
        continue
      const holders = workspaceOwners(t, tickets, root, aliases)
      if (
        holders.length &&
        (step !== 'workspace' ||
          t.workspaceWait?.mode !== 'read' ||
          holders.some((o) => o.workspace?.mode === 'write'))
      )
        continue
      seen.add(id)
      ready.push({ item: t.item, version: t.version, job: step, step, coordinatorChat: t.coordinatorChat })
    }
  return { grants, ready }
}
