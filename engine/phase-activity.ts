import { join } from 'node:path'
import { withDb, type Ticket, type Paths, type EventRow, type Store } from './store'
import { LEAD, ROLES, valid, text } from './labels'
import type { Links } from './usage'

export interface PhaseActivity {
  label: string
  version: number
  calls: Record<string, number>
}
interface Boundary {
  time: number
  label: string
  version: number
}

// Only count native questions sent by this coordinator on this Run to a
// dedicated chat. Never infer ownership from a similar chat title alone.
export function directChats(db: Store, t: Ticket, links: Links) {
  const extra = new Map<string, string>()
  if (!t.run || !valid(t.coordinatorChat) || !db.columns('journal_items').has('message_role')) return extra
  const from = 'orca_session_id:' + t.coordinatorChat
  const sql = `SELECT session_id chat,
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
  return extra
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
      list.push({ time, version: e.version + 1, label: text(phase.label || phase.criteria.join('、'), 60) })
    }
    if (e.op !== 'new' && e.op !== 'reopen') continue
    // On resumption include the lead's preflight in the new phase. A single
    // turn containing both verdict and reopen stays split at the event.
    if (e.op === 'reopen') {
      const turn = turns.find((r) => r.start <= time + 999 && r.finish >= time && r.start > priorVerdict)
      if (turn) time = turn.start
    }
    if (e.op === 'reopen' && queue.length && JSON.stringify(e.criteria) === JSON.stringify(queue[0].criteria))
      queue.shift()
    if (e.phaseQueue) queue.push(...e.phaseQueue)
    list.push({
      time,
      version: e.op === 'new' ? 1 : e.version + 1,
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
      const extra = directChats(db, t, links)
      const timeline = boundaries(db, t, events)
      const phases: PhaseActivity[] = timeline.map(({ label, version }) => ({ label, version, calls: {} }))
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
            counts[role] = (counts[role] ?? 0) + 1
          }
        }
      return { extra, phases: phases.length > 1 ? phases : [], partial }
    })
  } catch {
    return undefined
  }
}
