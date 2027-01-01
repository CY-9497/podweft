import { customBinding } from '../engine/role-binding'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { withDb, type Store, type Ticket } from '../engine/store'
import { LEAD, ROLES, valid } from '../engine/labels'
import type { DbProbe } from '../engine/schema'

export const sessionPath = (cache: string) => join(cache, 'agent-session-domain.db')

// A version alone does not guarantee a field. Probe each feature on the same
// read transaction as its queries. Never create or migrate a host database.
function capabilities(db: Store) {
  const journal = db.columns('journal_items'),
    records = db.columns('agent_session_records')
  const activity = ['session_id', 'kind', 'payload_json'].every((k) => journal.has(k))
  const features = {
    activity,
    threads: journal.has('session_id') && journal.has('codex_thread_id'),
    context: activity && journal.has('ordinal'),
    notices: activity && journal.has('message_role'),
    signals: activity && journal.has('hidden'),
    settlement: records.has('session_id') && records.has('record_json'),
  }
  return features
}
export type SessionProbe = DbProbe & { features?: ReturnType<typeof capabilities> }
export function checkSessions(cache: string): SessionProbe {
  const file = sessionPath(cache)
  if (!existsSync(file)) return { status: 'missing', issues: [] }
  try {
    return withDb(file, (db) => {
      const features = capabilities(db)
      const issues = Object.entries(features)
        .filter(([, enabled]) => !enabled)
        .map(([name]) => name)
      return {
        features,
        userVersion: Number(db.one('PRAGMA user_version')?.user_version),
        issues,
        status: !issues.length ? 'ready' : Object.values(features).some(Boolean) ? 'limited' : 'incompatible',
      }
    })
  } catch {
    return { status: 'unavailable', issues: [] }
  }
}

const journalQuery = `SELECT json_extract(payload_json,'$.observedAt') atMs,
 json_extract(payload_json,'$.body.input.command') command,
 json_extract(payload_json,'$.body.exitCode') code,json_extract(payload_json,'$.body.durationMs') ms,
 substr(json_extract(payload_json,'$.body.output.head'),1,512) head,json_extract(payload_json,'$.body.state') state,
 json_extract(payload_json,'$.body.output.digest') digest,json_extract(payload_json,'$.body.output.byteLength') size,json_extract(payload_json,'$.body.name') name
 FROM journal_items WHERE session_id=? AND kind='tool-call' AND hidden=0 AND json_valid(payload_json)
 AND json_extract(payload_json,'$.observedAt') BETWEEN ? AND ? ORDER BY atMs`
export class Sessions {
  readonly features: ReturnType<typeof capabilities>
  constructor(private db: Store) {
    this.features = capabilities(db)
  }
  threads() {
    const db = this.db
    return this.features.threads
      ? db.all(
          'SELECT DISTINCT session_id chat,codex_thread_id k FROM journal_items WHERE codex_thread_id IS NOT NULL',
        )
      : []
  }
  lastTurn(chat: string) {
    if (!this.features.settlement) return
    // A duplicate or unreadable record is not proof of an idle session.
    const rows = this.db.all(
      "SELECT CASE WHEN json_valid(record_json) THEN json_extract(record_json,'$.lastTurn.state') END state,CASE WHEN json_valid(record_json) THEN json_extract(record_json,'$.lastTurn.outcome') END outcome FROM agent_session_records WHERE session_id=? LIMIT 2",
      chat,
    )
    return rows.length === 1 ? rows[0] : undefined
  }
  context(chat: string) {
    if (!this.features.context) return
    const db = this.db
    const row = db.one(
      "SELECT json_extract(payload_json,'$.body.contextUsage.used') AS usage FROM journal_items WHERE session_id=? AND kind='turn' AND json_valid(payload_json) AND json_type(payload_json,'$.body.contextUsage.used')='object' ORDER BY ordinal DESC LIMIT 1",
      chat,
    )
    const usage = JSON.parse(row?.usage ?? 'null')
    if (
      Number.isFinite(usage?.windowTokens) &&
      usage.windowTokens > 0 &&
      Number.isFinite(usage.usedTokens) &&
      usage.usedTokens >= 0
    )
      return usage.usedTokens / usage.windowTokens
    if (Number.isFinite(usage?.percentage) && usage.percentage >= 0) return usage.percentage / 100
  }
  turns(chat: string) {
    if (!this.features.activity) return []
    const db = this.db
    return db.all(
      "SELECT json_extract(payload_json,'$.body.startedAt') start, json_extract(payload_json,'$.body.completedAt') finish, json_extract(payload_json,'$.body.state') state FROM journal_items WHERE session_id=? AND kind='turn' AND json_valid(payload_json) ORDER BY start",
      chat,
    )
  }
  toolTimes(chat: string) {
    if (!this.features.activity) return []
    const db = this.db
    return db.all(
      "SELECT json_extract(payload_json,'$.observedAt') atMs FROM journal_items WHERE session_id=? AND kind='tool-call' AND json_valid(payload_json)",
      chat,
    )
  }
  stats(chat: string) {
    if (!this.features.activity) return
    const db = this.db
    return db.one(
      "SELECT count(*) n,sum(kind='tool-call') tools,sum(kind='turn') turns,MAX(CASE WHEN kind='turn' AND json_valid(payload_json) THEN json_extract(payload_json,'$.body.contextUsage.used.usedTokens') END) peak FROM journal_items WHERE session_id=? AND kind in ('tool-call','turn')",
      chat,
    )
  }
  tools(chat: string) {
    if (!this.features.activity) return []
    const db = this.db
    const sql =
      "SELECT json_extract(payload_json,'$.body.name') name,json_extract(payload_json,'$.body.state') state,json_extract(payload_json,'$.body.exitCode') code,json_extract(payload_json,'$.body.input') raw,json_extract(payload_json,'$.body.output.digest') hash,json_extract(payload_json,'$.body.output.byteLength') bytes,json_extract(payload_json,'$.body.durationMs') ms FROM journal_items WHERE session_id=? AND kind='tool-call' AND json_valid(payload_json) ORDER BY json_extract(payload_json,'$.observedAt')"

    return db.db.prepare(sql).iterate(chat)
  }
  calls(chat: string, lo: number, hi: number) {
    if (!this.features.signals) return null
    const q = this.db.db.prepare(journalQuery)
    const text = (x: unknown) => (typeof x === 'string' ? x : null)
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
    return Array.from(q.iterate(chat, lo, hi), (row) => {
      const { atMs: at, command, code, ms, head, state, digest, size, name } = row
      return [
        num(at),
        text(command),
        num(code),
        num(ms),
        text(head),
        text(state),
        text(digest),
        num(size),
        text(name) ?? undefined,
      ] as const
    })
  }
  direct(t: Ticket, links: Map<string, Set<number>>, assignments: Map<string, NativeAssignment>) {
    if (!this.features.notices) return new Map<string, string>()
    return directChats(this.db, t, links, assignments)
  }
}
export function readSessions<T>(
  cache: string,
  read: (sessions: Sessions) => T,
  file = sessionPath(cache),
  timeoutMs = 450,
) {
  return withDb(file, (db) => read(new Sessions(db)), 'read', timeoutMs)
}

export interface NativeAssignment {
  chat: string
  start?: number
  end?: number
}

// Only count native questions sent by this coordinator on this Run to a
// dedicated chat. Never infer ownership from a similar chat title alone.
function directChats(
  db: Store,
  t: Ticket,
  links: Map<string, Set<number>>,
  assignments: Map<string, NativeAssignment>,
) {
  const extra = new Map<string, string>()
  if (!t.run || !valid(t.coordinatorChat)) return extra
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
    if (typeof row.envelope !== 'string' || !row.envelope.startsWith('{')) continue
    const env = JSON.parse(row.envelope)
    const m = env?.messages?.[0]
    if (
      !m ||
      typeof m.messageId !== 'string' ||
      !Array.isArray(env.messages) ||
      !Number.isSafeInteger(row.sent)
    )
      continue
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
    const role = parts
      .slice(1, 3)
      .filter(
        (part: string) => part !== LEAD && (t.teamScope?.general ? customBinding(t, part) : ROLES.has(part)),
      )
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
