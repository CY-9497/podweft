import { join } from 'node:path'
import { withDb, type Ticket, type Paths, type EventRow, type Store } from './store'
import { LEAD, ROLES, valid, text } from './labels'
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
export interface NativeAssignment {
  chat: string
  start?: number
  end?: number
}

// Only count native questions sent by this coordinator on this Run to a
// dedicated chat. Never infer ownership from a similar chat title alone.
function directChats(db: Store, t: Ticket, links: Links, assignments: Map<string, NativeAssignment>) {
  const extra = new Map<string, string>()
  if (!t.run || !valid(t.coordinatorChat) || !db.columns('journal_items').has('message_role')) return extra
  const from = 'orca_session_id:' + t.coordinatorChat
  const sql = `SELECT session_id chat,
    json_extract(payload_json,'$.observedAt') sent,
    json_extract(payload_json,'$.body.from.orchestration') envelope,
    json_extract(payload_json,'$.body.blocks[0].text') firstLine
    FROM journal_items WHERE kind='message' AND message_role='user' AND json_valid(payload_json)
    AND json_extract(payload_json,'$.body.from.orchestration.messages[0].runId')=?`
  const refused = new Set<string>()
  for (const row of db.all(sql, t.run)) {
    const { chat } = row
    if (!valid(chat) || links.has(chat) || refused.has(chat) || typeof row.firstLine !== 'string') continue
    const env = JSON.parse(row.envelope)
    const m = env.messages?.[0]
    if (
      env.message !== 'mail-notice' ||
      env.mailbox !== 'orca_session_id:' + chat ||
      env.messages.length !== 1 ||
      m.from !== from ||
      !m.messageId
    )
      continue
    if (!Array.isArray(m.content?.subject)) continue
    const [a, b] = m.content.subject
    if (
      !Number.isSafeInteger(a) ||
      !Number.isSafeInteger(b) ||
      a < 1 ||
      b <= a ||
      b > row.firstLine.length ||
      !row.firstLine.slice(0, a).includes('(question)')
    )
      continue
    const parts = row.firstLine.slice(a, b).split(' · ')
    const role = parts.slice(1, 3).filter((part: string) => ROLES.has(part) && part !== LEAD)
    if (parts[0] !== '#' + t.item || role.length !== 1) {
      extra.delete(chat)
      refused.add(chat)
      continue
    }
    if (extra.has(chat) && extra.get(chat) !== role[0]) {
      extra.delete(chat)
      refused.add(chat)
      continue
    }
    extra.set(chat, role[0])
    const previous = assignments.get(m.messageId)
    if (!previous) assignments.set(m.messageId, { chat, start: row.sent })
    else if (previous.chat !== chat) {
      for (const id of [previous.chat, chat]) {
        refused.add(id)
        extra.delete(id)
      }
    } else if (Number.isSafeInteger(row.sent)) previous.start = Math.min(previous.start ?? row.sent, row.sent)
  }
  for (const chat of extra.keys()) {
    const mixed = db.one(
      `SELECT 1 FROM journal_items WHERE session_id=? AND kind='message' AND message_role='user'
      AND (NOT json_valid(payload_json) OR json_extract(payload_json,'$.body.from.orchestration.messages[0].runId') IS NOT ?
        OR json_extract(payload_json,'$.body.from.orchestration.messages[0].from') IS NOT ?) LIMIT 1`,
      chat,
      t.run,
      from,
    )
    if (mixed) extra.delete(chat)
  }
  for (const [ref, a] of assignments) if (!extra.has(a.chat)) assignments.delete(ref)
  if (assignments.size)
    for (const row of db.all(
      `SELECT json_extract(payload_json,'$.observedAt') atMs,
    json_extract(payload_json,'$.body.from.orchestration') envelope,
    json_extract(payload_json,'$.body.blocks[0].text') content
    FROM journal_items WHERE session_id=? AND kind='message' AND message_role='user' AND json_valid(payload_json)
    AND json_extract(payload_json,'$.body.from.orchestration.message')='mail-notice'`,
      t.coordinatorChat,
    )) {
      const env = JSON.parse(row.envelope)
      if (env.mailbox !== 'run:' + t.run || !Array.isArray(env.messages) || typeof row.content !== 'string')
        continue
      for (const m of env.messages) {
        const range = m?.content?.payload
        if (
          m?.runId !== t.run ||
          !Array.isArray(range) ||
          !range.every(Number.isSafeInteger) ||
          range.length !== 2 ||
          range[0] < 0 ||
          range[1] > row.content.length
        )
          continue
        try {
          const payload = JSON.parse(row.content.slice(...range))
          const a = assignments.get(payload.requestId)
          if (
            !a ||
            m.from !== 'orca_session_id:' + a.chat ||
            !payload.botAnswer ||
            !Number.isSafeInteger(row.atMs) ||
            row.atMs < (a.start ?? 0)
          )
            continue
          // Progress and final answers share a request ID. Count a reply once,
          // never infer acceptance or completion from the message text.
          a.end = Math.max(a.end ?? 0, row.atMs)
        } catch {
          continue
        }
      }
    }
  return extra
}

// Older ledgers have no batch field. Only group adjacent stages when the
// recorded title, scope or phase heading supplies a common identifier.
function batchName(e: EventRow[1]) {
  const heading = /^\s*([A-Z]\d*)\s*(?:阶段|·|Phase\b)/i.exec(e.note ?? '')?.[1]
  const scope = /(?:^|\s)([A-Z]\d*)\s*(?:评测阶段|阶段|phase\b)/i.exec(e.scopeReason ?? '')?.[1]
  const title = /^(?:\[[^\]]+\])*\[([A-Z]\d+)\]/.exec(e.title ?? '')?.[1]
  return heading || scope || title
}

function boundaries(db: Store, t: Ticket, events: EventRow[]) {
  const list: Boundary[] = []
  const turns = valid(t.coordinatorChat)
    ? db.all(
        `SELECT json_extract(payload_json,'$.body.startedAt') start,
    json_extract(payload_json,'$.body.completedAt') finish FROM journal_items
    WHERE session_id=? AND kind='turn' AND json_valid(payload_json)`,
        t.coordinatorChat,
      )
    : []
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
    return withDb(join(p.cache, 'agent-session-domain.db'), (db) => {
      const assignments = new Map<string, NativeAssignment>()
      const extra = directChats(db, t, links, assignments)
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
      let partial = false
      if (phases.length > 1)
        for (const [chat, role] of [...roles, ...extra]) {
          if ((links.get(chat)?.size ?? 1) !== 1) {
            partial = true
            continue
          }
          const rows = db.all(
            "SELECT json_extract(payload_json,'$.observedAt') atMs FROM journal_items WHERE session_id=? AND kind='tool-call' AND json_valid(payload_json)",
            chat,
          )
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
