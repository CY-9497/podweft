import { readSessions, type Sessions, type NativeAssignment } from '../host/sessions'
export type { NativeAssignment } from '../host/sessions'
import type { Ticket, Paths, EventRow } from './store'
import { valid, text } from './labels'
import type { Links } from './usage'

export interface PhaseActivity {
  label: string
  version: number
  calls: Record<string, number>
  result?: 'PASS' | 'FAIL' | 'BLOCKED' | 'CANCELED'
  checks?: Record<string, number>
  channels?: string[]
  temporary?: 'removed' | 'pending' | 'retained'
}
interface Boundary {
  time: number
  label: string
  version: number
  group: string
}

// Older ledgers have no batch field. Only group adjacent stages when the
// recorded title, scope or phase heading supplies a common identifier.
function batchName(e: EventRow[1]) {
  const heading = /^\s*([A-Z]\d*)\s*(?:阶段|·|Phase\b)/i.exec(e.note ?? '')?.[1]
  const scope = /(?:^|\s)([A-Z]\d*)\s*(?:评测阶段|阶段|phase\b)/i.exec(e.scopeReason ?? '')?.[1]
  const title = /^(?:\[[^\]]+\])*\[([A-Z]\d+)\]/.exec(e.title ?? '')?.[1]
  return heading || scope || title
}

function boundaries(db: Sessions, t: Ticket, events: EventRow[]) {
  const list: Boundary[] = []
  const turns = valid(t.coordinatorChat) ? db.turns(t.coordinatorChat) : []
  let priorVerdict = 0
  const queue: { criteria: string[]; label?: string }[] = []
  for (const [ts, e] of events) {
    let time = Date.parse(ts)
    if (!Number.isFinite(time)) continue
    if (e.op === 'phases') {
      queue.push(...(e.phaseQueue ?? []))
      continue
    }
    if (e.op === 'phase-blocked') priorVerdict = time
    if (e.op === 'verdict') {
      priorVerdict = time
      if (e.result !== 'PASS' || !queue.length) continue
      const phase = queue.shift()!
      list.push({
        time,
        version: e.version + 1,
        label: text(phase.label || phase.criteria.join('、'), 60),
        group: list.at(-1)?.group ?? 'v' + (e.version + 1),
      })
    }
    if (e.op !== 'new' && e.op !== 'reopen') continue
    // On resumption include the lead's preflight in the new phase. A single
    // turn containing both verdict and reopen stays split at the event.
    if (e.op === 'reopen') {
      const turn = turns.find((r) => r.start <= time + 999 && r.finish >= time && r.start > priorVerdict)
      if (turn) time = turn.start
    }
    const resume =
      e.op === 'reopen' && queue.length && JSON.stringify(e.criteria) === JSON.stringify(queue[0].criteria)
    if (resume) queue.shift()
    if (e.phaseQueue) queue.push(...e.phaseQueue)
    const version = e.op === 'new' ? 1 : e.version + 1
    list.push({
      time,
      version,
      group: (resume && list.at(-1)?.group) || batchName(e) || 'v' + version,
      label: text(e.criteria?.join('、') ?? '', 60),
    })
  }
  return list
}

export function phaseActivity(
  p: Paths,
  t: Ticket,
  events: EventRow[],
  roles: Map<string, string>,
  links: Links,
) {
  try {
    return readSessions(p.cache, (db) => {
      const assignments = new Map<string, NativeAssignment>()
      const extra = db.direct(t, links, assignments)
      // A legacy attach can lack a chat UUID. Never count its request twice.
      for (const [, event] of events) if (event.op === 'attach') assignments.delete(event.ref)
      const retained = new Set([...assignments.values()].map((a) => a.chat))
      for (const chat of extra.keys()) if (!retained.has(chat)) extra.delete(chat)
      const timeline = boundaries(db, t, events)
      const buckets = timeline.map(() => new Map<string, number>())
      const phases: PhaseActivity[] = timeline.map(({ label, version }) => ({ label, version, calls: {} }))
      const byVersion = new Map(phases.map((p) => [p.version, p]))
      for (const [, e] of events) {
        const row = byVersion.get(e.version)
        if (!row) continue
        if (e.op === 'candidate') {
          delete row.result
          delete row.checks
          delete row.channels
        }
        if (e.op === 'cancel') row.result = 'CANCELED'
        if (e.op === 'phase-blocked') row.result = 'BLOCKED'
        if (e.op === 'verdict' && ['PASS', 'FAIL', 'BLOCKED'].includes(e.result)) row.result = e.result
        if (e.op === 'release' && e.confirmed && e.completed && e.results) {
          if (['removed', 'retained', 'pending'].includes(e.temporary)) row.temporary = e.temporary
          const counts: Record<string, number> = {}
          const observed = new Set<string>()
          for (const result of Object.values<{ status?: string; via?: string }>(e.results)) {
            const s = result?.status
            if (s && ['PASS', 'FAIL', 'BLOCKED', 'UNTESTED'].includes(s)) counts[s] = (counts[s] ?? 0) + 1
            if ((s === 'PASS' || s === 'FAIL') && typeof result.via === 'string')
              for (const via of result.via.split('+'))
                if (['source', 'ui', 'api', 'data', 'manual', 'ops', 'mock'].includes(via)) observed.add(via)
          }
          if (Object.keys(counts).length) {
            row.checks = counts
            row.channels = [...observed]
          }
        }
      }
      let partial = !db.features.activity
      if (phases.length > 1)
        for (const [chat, role] of [...roles, ...extra]) {
          if ((links.get(chat)?.size ?? 1) !== 1) {
            partial = true
            continue
          }
          const rows = db.toolTimes(chat)
          if (!rows.length) partial = true
          for (const { atMs } of rows) {
            if (!Number.isSafeInteger(atMs)) {
              partial = true
              continue
            }
            const idx = Math.max(
              0,
              timeline.findLastIndex((r) => r.time <= atMs),
            )
            const counts = phases[idx].calls
            buckets[idx].set(chat, (buckets[idx].get(chat) ?? 0) + 1)
            counts[role] = (counts[role] ?? 0) + 1
          }
        }
      return {
        extra,
        phases: phases.length > 1 ? phases : [],
        partial,
        timeline,
        buckets,
        assignments: [...assignments.values()],
      }
    })
  } catch {
    return undefined
  }
}
