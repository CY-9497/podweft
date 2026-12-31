import { currentNotice, jobHealth, serviceState, summarize, type Notice } from './health'
import { label, LEAD, ownership, valid } from './labels'
import { CLOSED, permits } from './queue-policy'
import { any, canonicalJson, digest, entries, type Row, type Ticket } from './store'
import type { Card } from './trace'

export type RecoveryAction = 'verify' | 'inbox' | 'sender' | 'coordinator'
export type RecoveryCode =
  | Notice['state']
  | 'unbound'
  | 'sendFailed'
  | 'attention'
  | 'restart'
  | 'paused'
  | 'planned'
  | 'approval'
  | 'ruling'
  | 'blocked'
  | 'stopped'
  | 'handoff'
  | 'limit'
  | 'workspace'
  | 'service'
export interface RecoveryRow {
  key: string
  code: RecoveryCode
  role: string
  action?: RecoveryAction
  inbox?: boolean
  evidence?: string
  owners?: number[]
  nativeHold?: boolean
  kind?: Notice['kind']
  summary?: ReturnType<typeof summarize>
  serviceIssue?: 'head' | 'environment' | 'down' | 'degraded'
}
export interface RecoveryRequest {
  item: number
  key: string
  action: RecoveryAction
}
export type RecoveryResult = { status: 'verified' | 'unconfirmed' | 'unavailable' | 'changed' | 'opened' }

// The worker resolves these private targets again at click time. Only the view
// crosses the panel boundary. A past alert in the replay is never actionable.
interface Target {
  view: RecoveryRow
  chat?: string
  job?: string
  run?: string
}
const qa = '测试工程师'
export function recoveryTargets(
  t: Ticket,
  card: Pick<Card, 'stage' | 'closed' | 'native'>,
  mirror?: Row,
  now = Date.now(),
) {
  const rows: Target[] = []
  const native = typeof card.native === 'string' ? card.native.replaceAll('_', '-') : ''
  if (card.closed || CLOSED.has(t.stage) || CLOSED.has(native) || native === 'cancelled' || t.externalClosure)
    return rows

  const owner = ownership(t)
  function linked(chat: string | undefined, role: string) {
    return valid(chat) && owner.get(chat) === role && !t.coordinatorHistory?.includes(chat) ? chat : undefined
  }
  const lead = linked(t.coordinatorChat, LEAD)
  const key = (code: RecoveryCode, source: string, notice?: Notice) =>
    digest(
      canonicalJson([t.item, t.version, t.rev, t.run, t.candidate, t.coordinatorChat, code, source, notice]),
    )
  function add(
    code: RecoveryCode,
    source = '',
    role = LEAD,
    evidence?: string,
    serviceIssue?: RecoveryRow['serviceIssue'],
  ) {
    const view: RecoveryRow = { key: key(code, source), code, role: label(role, 32) || LEAD }
    if (lead) view.action = 'coordinator'
    if (evidence) view.evidence = label(evidence, 120)
    if (serviceIssue) view.serviceIssue = serviceIssue
    rows.push({ view, chat: lead })
    return view
  }

  // A newer host hold wins over a stale coordinator snapshot. Do not offer
  // notice actions behind a manual gate or after the native owner changed.
  if (native === 'paused' || t.stage === 'paused')
    add('paused', '', LEAD, t.stage === 'paused' ? t.next : undefined).nativeHold = native === 'paused'
  else if (native === 'planned' && t.startedNative && t.stage !== 'queued') add('planned')
  else if (any(t.approval) || native === 'needs-you' || t.stage === 'decision')
    add(
      'approval',
      '',
      LEAD,
      t.approval?.summary || (t.stage === 'decision' ? t.next : undefined),
    ).nativeHold = native === 'needs-you'
  else if (t.stage === 'escalate') add('ruling', '', LEAD, t.evidence)
  else if (
    t.stage === 'blocked' ||
    (native === 'waiting' && ![t.workspaceWait, t.slotWait, t.accountWait, t.waitingGrant].some(any))
  )
    add('blocked', '', LEAD, t.stage === 'blocked' ? t.next : undefined).nativeHold = native === 'waiting'
  if (any(t.recoveryLimit)) for (const role of Object.keys(t.recoveryLimit)) add('limit', role, role)
  for (const [id, j] of entries(t.checkStop)) add('stopped', id, j.role, j.checkpoint?.done)
  if (rows.length) return rows
  if (any(t.workspaceWait)) {
    const row = add('workspace')
    if (Array.isArray(t.workspaceWait.owners))
      row.owners = t.workspaceWait.owners.filter((id: number) => Number.isSafeInteger(id) && id > 0)
  }
  for (const [role, j] of entries(t.handoffs))
    add('handoff', role, j.role || role, j.verified || j.checkpoint?.done)
  const active =
    card.stage === 'test' && (!native || ['working', 'in-progress'].includes(native)) && permits(t, mirror)
  for (const [id, j] of Object.entries(t.jobs ?? {})) {
    const code = jobHealth(t, id, j, now)
    if (!code || code === 'registered' || code === 'dispatching') continue
    if (code === 'sendFailed') {
      add(code, id, j.role)
      continue
    }
    if (code === 'attention' || code === 'unbound' || code === 'restart') {
      add(code, id, j.role, j.attention?.stopReason || j.checkpoint?.done)
      continue
    }
    if (!active) continue
    const notice = currentNotice(t, id)
    if (!notice) {
      // Legacy restart receipts can lack a tracked notification entirely.
      if (!j.notice && code === 'unknown' && j.restartResult && j.chat === t.chats?.[qa]) {
        const chat = linked(j.chat, qa)
        rows.push({ view: { key: key(code, id), code, role: qa, kind: 'restart', inbox: !!chat }, chat })
      }
      continue
    }
    const sender = notice.kind === 'restart' ? LEAD : qa
    const recipient = sender === LEAD ? qa : LEAD
    const view: RecoveryRow = { key: key(code, id, notice), code, kind: notice.kind, role: recipient }
    if (notice.kind === 'results') view.summary = summarize(j)
    if (code === 'pending') {
      view.role = sender
      const chat = linked(notice.from, sender)
      if (chat) view.action = 'sender'
      rows.push({ view, chat })
    } else if (code === 'delivered') {
      if (lead) view.action = 'coordinator'
      rows.push({ view, chat: lead })
    } else if (code === 'unknown' || code === 'notified') {
      const chat = linked(notice.to, recipient)
      view.inbox = !!chat
      if (notice.messageId || notice.marker) view.action = 'verify'
      rows.push({ view, chat, job: id, run: notice.run })
    }
  }
  for (const [component, r] of entries(t.services)) {
    if (!r) continue
    const state = serviceState(r)
    const issue =
      r.environment && t.environment && r.environment !== t.environment
        ? 'environment'
        : r.head && t.workspace?.head && r.head !== t.workspace.head
          ? 'head'
          : state === 'down' || state === 'degraded'
            ? state
            : undefined
    if (issue) add('service', component, '实施运维工程师', component, issue)
  }
  return rows
}
