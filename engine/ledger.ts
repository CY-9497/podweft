import { itemStatus } from '../host/item-status'
import { customBinding } from './role-binding'
import { nativeOwner, nativeNumber } from './native-address'
import { nativeStates } from '../host/items'
import { auditSummary } from './audit-summary'
import { phaseActivity } from './phase-activity'
import { efficiencyScope } from './efficiency-scope'
import { botName } from './role-binding'
import { authorityView } from './authority'
import { decisionReport } from './decision-log'
import { dispatchDeadline, health, pendingNotice } from './health'
import { recoveryTargets } from './recovery'
import { workflowNext } from './workflow'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  withDb,
  type Paths,
  type Row,
  type Ticket,
  type EventRow,
  type Cli,
  digest,
  jsonFile,
  values,
  iso,
} from './store'
import { trace, project, type Card } from './trace'
import { usage, type Links, type Closed, saveCache } from './usage'
import type { TurnWindow } from './usage'
import { ROLES, ownership, valid, label, NATIVE, STAGES, secs } from './labels'

export function progression(
  tickets: Map<number, Ticket>,
  events: Map<number, EventRow[]>,
  summaries: Row[],
  n: number,
) {
  const current = tickets.get(n)!,
    pid = current.projectId
  const team = new Map([...tickets].filter(([k, t]) => t.projectId === pid && (pid || k === n)))
  // Free text refers to the number shown by Orca, scoped to the original lead.
  const byNative = new Map(
    [...team].map(([id, t]) => [JSON.stringify([nativeOwner(t), nativeNumber(t)]), id]),
  )
  const versions = new Map<number, Map<number, Row>>(),
    parents = new Map<number, Set<number>>(),
    children = new Map<number, Set<number>>()
  for (const id of team.keys()) {
    versions.set(id, new Map())
    parents.set(id, new Set())
    children.set(id, new Set())
  }
  function connect(id: number, k: number) {
    if (team.has(k) && k < id) {
      parents.get(id)!.add(k)
      children.get(k)!.add(id)
    }
  }
  for (const r of summaries) {
    if (!team.has(r.item) || r.projectId !== pid) continue
    versions.get(r.item)!.set(r.version, r)
    for (const k of r.related || []) connect(r.item, k)
  }
  for (const [id, t] of team) {
    if (t.relatedItem) connect(id, t.relatedItem)
    for (const s of [t.title, ...values(t.strategy?.materials)])
      for (const m of String(s).matchAll(/(?:事项|关联|续|源自|基于|前单)\s*#\s*(\d+)/g)) {
        const original = byNative.get(JSON.stringify([nativeOwner(t), +m[1]]))
        if (original !== undefined) connect(id, original)
      }
    const rows = versions.get(id)!
    for (const [at, x] of events.get(id) || []) {
      const v = x.version || 1
      if (rows.has(v)) continue
      if (x.op === 'verdict' && x.result === 'PASS') rows.set(v, { result: 'PASS', summary: x.evidence, at })
      else if (x.op === 'cancel' || x.externalClosure)
        rows.set(v, { result: x.op === 'cancel' ? 'CANCELED' : 'UNVERIFIED', summary: x.note, at })
    }
  }
  function info(id: number, relation: string) {
    const t = team.get(id)!
    return {
      item: id,
      relation,
      title: label(t.title, 115),
      versions: versions.get(id)!.size,
      at: t.created || t.updated,
    }
  }
  function walk(edges: typeof parents, kind: string) {
    const found = new Set<number>(),
      stack = [n]
    while (stack.length)
      for (const k of edges.get(stack.pop()!)!)
        if (!found.has(k)) {
          found.add(k)
          stack.push(k)
        }
    return [...found].sort((a, b) => a - b).map((k) => info(k, kind))
  }
  const reasons = new Map<number, string>()
  for (const [, x] of events.get(n) || [])
    if (['reopen', 'revise', 'change', 'answer'].includes(x.op) && x.version)
      reasons.set(x.version + 1, label(x.impact || x.note || x.summary, 180))
  const details = versions.get(n)!,
    latest = current.version || 1
  const history = [...new Set([...details.keys(), ...reasons.keys(), latest])]
    .filter((v) => v <= latest)
    .sort((a, b) => b - a)
    .map((version) => {
      const d: Row = details.get(version) || {},
        row: Row = {
          version,
          at: d.at ?? null,
          result: d.result ?? null,
          reason: reasons.get(version) ?? null,
          design: d.verification === 'design',
          current: version === current.version,
        }
      for (const k of [
        'summary',
        'decisions',
        'implementation',
        'risks',
        'nextSteps',
        'module',
        'environment',
      ])
        if (d[k]) {
          let v = String(d[k])
          if (d.candidate?.length >= 5) v = v.replaceAll(d.candidate, '')
          row[k] = label(v.replace(/（SHA256 [a-fA-F0-9…. ]+）|^候选\s*=\s*/g, ''), 470)
        }
      for (const k of ['files', 'scope', 'conditions'])
        row[k] = (d[k] || []).map((v: string) => label(v, 180)).filter(Boolean)
      return row
    })
  return {
    links: [...walk(parents, '前序'), info(n, '本事项'), ...walk(children, '后续')],
    versions: history,
  }
}

// Measure the union of actual Orca turns, including coordination. Never use
// assignment-to-receipt or ticket age to fill gaps in the journal.
export function activeSpan(
  chats: Iterable<string>,
  stats: Map<string, Row>,
  created: string | null,
  until: string,
  live: boolean,
) {
  const floor = created ? Date.parse(created) : NaN
  const limit = Date.parse(until)
  const spans: Array<[number, number]> = []
  let partial = false
  for (const chat of chats) {
    const data = stats.get(chat)?.execution
    if (!data?.windows.length || data.incomplete) partial = true
    for (const [a, b] of (data?.windows ?? []) as TurnWindow[]) {
      if (b == null && !live) {
        partial = true
        continue
      }
      const start = Math.max(a, floor),
        end = Math.min(b ?? limit, limit)
      if (start < end) spans.push([start, end])
    }
  }
  let right = -Infinity,
    ms = 0
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    ms += Math.max(0, end - Math.max(start, right))
    right = Math.max(right, end)
  }
  return { seconds: spans.length ? Math.round(ms / 1000) : null, partial }
}

function reflect(
  p: Paths,
  cards: Card[],
  owner: string | undefined,
  versions: Map<number, number>,
  tickets: Map<number, Ticket>,
) {
  if (!cards.length) return
  try {
    const cache = new Map<string, ReturnType<typeof nativeStates>>()
    for (const c of cards) {
      const ticket = tickets.get(c.item)!
      const lead = nativeOwner(ticket) ?? owner
      if (!lead || !versions.has(c.item)) continue
      if (!cache.has(lead)) cache.set(lead, nativeStates(p.cache, lead))
      const v = versions.get(c.item),
        r = cache.get(lead)?.get(nativeNumber(ticket))
      if (v == null || !r || r.version < v) continue
      const status = itemStatus(String(r.status))
      const terminal = ['done', 'canceled'].includes(status)
      const reopen =
        r.version > v && c.closed && ['in-progress', 'planned', 'needs-you', 'waiting'].includes(status)
      // A native hold can be newer than the coordinator's last activity.
      // Retain the delivery stage in the ledger so a resume reveals it again.
      c.native = status
      if (!c.closed && ['needs-you', 'paused', 'waiting'].includes(status)) {
        c.stage = NATIVE[status]
        c.phase = STAGES[c.stage]
        c.execution = c.phase
        c.attention = true
        if (!c.approval && status !== 'waiting') c.next = ''
        continue
      }
      if (!terminal && !reopen) continue
      // A native card that ended while the ledger was still working was closed
      // by the user, not accepted: keep it apart from a verified completion
      // until the coordinator records the closure on the ticket.
      const unrecorded = terminal && !['done', 'canceled'].includes(c.stage)
      c.stage = terminal ? status : NATIVE[status] || 'native'
      if (status === 'canceled' || reopen || unrecorded) c.verdict = null
      if (unrecorded || reopen) c.externalClosure = unrecorded
      if (c.phase !== '已结束·未验收' || !terminal)
        c.phase = unrecorded ? '已结束·未验收' : STAGES[c.stage] || '进行中'
      c.closed = terminal
      c.next = ''
      c.execution = c.phase
      const stamp = terminal ? r.ended || r.updated_at : r.updated_at
      if (typeof stamp === 'number' && stamp > 0 && stamp < 253402300800000) {
        c.updated = iso(stamp)
        c.elapsed = secs(c.created || undefined, terminal ? c.updated : iso())
      }
    }
  } catch {
    /* Older host schemas may lack the item mirror. Keep the coordinator view. */
  }
}
const listFields =
  'item title project stage phase active closed attention created updated attempts elapsed execution next verdict rounds wait approval externalClosure'.split(
    ' ',
  ) as (keyof Card)[]
export function readCards(
  p: Paths,
  op: 'list' | 'run' | 'detail' | 'snapshot',
  item?: number,
  capture?: (targets: ReturnType<typeof recoveryTargets>) => void,
  onDispatch?: (item: number, deadline?: number) => void,
) {
  if (!existsSync(p.db)) return op === 'list' ? { cards: [], missing: true } : null
  const readAt = Date.now(),
    now = iso(readAt),
    single = op === 'run',
    brief = op === 'list',
    tickets = new Map<number, Ticket>(),
    versions = new Map<number, number>(),
    native = new Map<number, Row>(),
    events = new Map<number, EventRow[]>()
  const filter = single ? ' WHERE id=?' : '',
    params = single ? [item!] : []
  const { owner, summaries } = withDb(p.db, (db) => {
    for (const r of db.all('SELECT id,data FROM tickets' + filter, ...params))
      tickets.set(r.id, JSON.parse(r.data))
    const nativeTable = db.has('native')
    const column =
      nativeTable && db.all('PRAGMA table_info(native)').some((r) => r.name === 'version')
        ? 'version'
        : 'NULL'
    if (nativeTable)
      for (const r of db.all('SELECT id,data,' + column + ' version FROM native' + filter, ...params)) {
        const d = JSON.parse(r.data)
        native.set(r.id, d)
        versions.set(r.id, r.version)
        if (!tickets.has(r.id))
          tickets.set(r.id, {
            item: r.id,
            nativeNumber: d.nativeNumber,
            nativeOwner: d.nativeOwner,
            stage: NATIVE[d.status] || 'native',
            title: d.title,
            updated: d.updated,
            project: '仅原生记录',
          })
      }
    for (const r of db.all(
      'SELECT item,ts,data FROM events' + (single ? ' WHERE item=?' : '') + ' ORDER BY rowid',
      ...params,
    )) {
      if (!tickets.has(r.item)) continue
      if (!events.has(r.item)) events.set(r.item, [])
      events.get(r.item)!.push([r.ts, JSON.parse(r.data)])
    }
    const hasConfig = db.has('config')
    return {
      owner: hasConfig && db.one("SELECT data FROM config WHERE name='bot'")?.data,
      summaries:
        op === 'detail' && hasConfig
          ? db.all("SELECT data FROM config WHERE name LIKE 'delivery:%'").map((r) => JSON.parse(r.data))
          : [],
    }
  })
  const links: Links = new Map(),
    closed: Closed = new Map(),
    traces = new Map<number, ReturnType<typeof trace>>()
  for (const [id, t] of tickets) {
    const h = trace(t, events.get(id) || [], now, brief || (item != null && item !== id))
    traces.set(id, h)
    for (const c of h.roles.keys()) {
      if (!links.has(c)) links.set(c, new Set())
      links.get(c)!.add(id)
    }
    if (t.stage === 'done' || t.stage === 'canceled') closed.set(id, [t.created, t.updated])
  }
  const details =
    op === 'detail' && item != null && tickets.has(item)
      ? phaseActivity(p, tickets.get(item)!, events.get(item) ?? [], traces.get(item)!.roles, links)
      : undefined
  if (details && item != null)
    for (const [chat, role] of details.extra) {
      links.set(chat, new Set([item]))
      traces.get(item)!.roles.set(chat, role)
    }
  const { stats, at } = brief || single ? { stats: new Map(), at: null } : usage(p, links, closed, item)
  if (op === 'snapshot') return { covered: [...stats.values()].filter((s) => s.usage).length }
  const cards: Card[] = []
  for (const [id, t] of tickets)
    if (item == null || item === id)
      cards.push(project(t, traces.get(id)!, stats, now, native.get(id), brief))
  reflect(p, cards, owner, versions, tickets)
  // The worker needs at most one wake-up per visible item. Keep job and
  // message identifiers inside the ledger, never in the panel response.
  if (onDispatch)
    for (const c of cards) {
      let next: number | undefined
      if (!c.closed)
        for (const job of Object.values(tickets.get(c.item)?.jobs ?? {})) {
          const until = dispatchDeadline(job, readAt)
          if (until !== undefined && (next === undefined || until < next)) next = until
        }
      onDispatch(c.item, next)
    }
  if (brief) {
    cards.sort(
      (a, b) => Number(a.closed) - Number(b.closed) || String(b.updated || '').localeCompare(a.updated || ''),
    )
    return {
      cards: cards.map((c) => {
        const raw = tickets.get(c.item)!
        return {
          ...Object.fromEntries(listFields.map((k) => [k, c[k]])),
          ...(!c.closed &&
          (recoveryTargets(raw, c, native.get(c.item), readAt).length ||
            ['blocked', 'decision'].includes(raw.codeReview?.status))
            ? { attention: true }
            : {}),
          ...(raw.nativeNumber ? { nativeNumber: raw.nativeNumber } : {}),
          ...(raw.teamScope
            ? { team: raw.teamScope.team, ...(raw.teamScope.teamId ? { teamId: raw.teamScope.teamId } : {}) }
            : {}),
          authority: authorityView(raw.authority, !c.closed && !!raw.version),
          ...(raw.version ? { version: raw.version } : {}),
        }
      }),
      asOf: now,
    }
  }
  if (!cards.length) return null
  const card = cards[0]
  const t = tickets.get(card.item)!
  Object.assign(
    card,
    {
      ...(t.nativeNumber ? { nativeNumber: t.nativeNumber } : {}),
      ...(t.teamScope
        ? { team: t.teamScope.team, ...(t.teamScope.teamId ? { teamId: t.teamScope.teamId } : {}) }
        : {}),
      authority: authorityView(t.authority, !card.closed && !!t.version),
    },
    decisionReport(
      card.closed && t.stage === 'decision' ? { ...t, stage: card.stage } : t,
      events.get(card.item) ?? [],
      now,
    ),
  )
  // Native holds and closures can arrive ahead of the coordinator's mirror.
  const targets = recoveryTargets(t, card, native.get(card.item), readAt)
  capture?.(targets)
  const recovery = targets.map((target) => target.view)
  if (recovery.length) Object.assign(card, { recovery })
  const has = (code: string) => recovery.some((row) => row.code === code)
  const pending = has('pending') ? pendingNotice(t) : undefined
  const held = recovery.some((row) =>
    ['paused', 'planned', 'approval', 'ruling', 'blocked', 'limit', 'stopped'].includes(row.code),
  )
  const status = card.closed
    ? []
    : health(t, readAt).filter(
        (row) =>
          ['registered', 'reviewed'].includes(row.code) ||
          (row.code === 'dispatching' && !held) ||
          has(row.code),
      )
  if (status.length) Object.assign(card, { health: status })
  if (pending) {
    const { action, job, role } = pending
    Object.assign(card, { pendingNotice: { action, job, role } })
  }
  if (t.codeReview) {
    const grant = withDb(
      p.db,
      (db) => db.one('SELECT data FROM config WHERE name=?', 'podweft:publication:' + t.item)?.data,
    )
    Object.assign(card, { audit: auditSummary(t, grant ? JSON.parse(grant) : undefined) })
  }
  const flow = workflowNext(t.workflow)
  if (flow)
    Object.assign(card, {
      workflow: {
        mode: flow.mode,
        scope: flow.scope,
        skipped: flow.skipped,
        team: flow.team,
        name: flow.name,
        revision: flow.revision,
        step: flow.step,
        ...(flow.failure ? { failure: flow.failure } : {}),
      },
    })
  if (single) return card
  return {
    ...card,
    ...efficiencyScope(card, stats, details, now, activeSpan),
    pendingCleanupVersions: Object.entries(t.qaCleanup ?? {})
      .filter(([, s]) => s === 'pending')
      .map(([v]) => Number(v))
      .filter(Number.isSafeInteger),
    usageAt: at,
    evolution: progression(tickets, events, summaries, item!),
    ...(details
      ? { phaseActivity: details.phases, phasePartial: details.partial, directChats: details.extra.size }
      : {}),
  }
}
export function snapshot(p: Paths) {
  if (!existsSync(p.db)) return
  const stamp = join(p.base, 'podweft-usage', 'closed-state.json')
  const closed = withDb(p.db, (db) =>
    db
      .tickets()
      .filter((t) => ['canceled', 'done'].includes(t.stage))
      .map((t) => [String(t.item), t.updated])
      .sort(),
  )
  if (!closed.length) return
  const key = digest('(2, [' + closed.map(([k, v]) => "('" + k + "', '" + v + "')").join(', ') + '])')
  if (jsonFile(stamp).key === key) return
  const out = readCards(p, 'snapshot') as { covered: number }
  if (out?.covered) saveCache(stamp, { key })
}
export async function openChat(p: Paths, item: number, chat: string, run: Cli) {
  if (!valid(chat) || !existsSync(p.db)) return false
  const role = withDb(p.db, (db) => {
    const row = db.one('SELECT data FROM tickets WHERE id=?', item)
    if (!row) return
    const t: Ticket = JSON.parse(row.data)
    const fn = ownership(t).get(chat)
    if (fn && (ROLES.has(fn) || customBinding(t, fn)) && !t.coordinatorHistory?.includes(chat))
      return botName(t, fn)
  })
  if (!role) return false
  const list = await run('bot', 'chats', '--bot', role, '--environment', 'local')
  if (list.bot !== role || !list.chats?.some((c: Row) => c.id === chat && !c.closed && !c.home)) return false
  const opened = await run('bot', 'chats', 'open', chat, '--bot', role, '--focus', '--environment', 'local')
  return !!opened && opened.opened !== false
}
