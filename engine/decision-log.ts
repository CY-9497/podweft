import { LABELS, scopeLabel, scopes, levelLabel, type DecisionEntry, type DecisionStats } from './authority'
import { label, LEAD } from './labels'
import type { EventRow, Row, Ticket } from './store'

const choices = new Map([
  ['approve', '同意'],
  ['revise', '打回修改'],
  ['hold', '暂缓'],
  ['cancel', '取消'],
])
const steps = new Map([
  ['ops-review', 'operations'],
  ['repair-review', 'repair'],
  ['change', 'change'],
  ['decision', ''],
  ['request-decision', 'choice'],
])

interface Request {
  entry: DecisionEntry
  step: string
  id?: string
  artifact?: string
  summary?: string
  held?: boolean
}

const field = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
function sameVersion(a?: number, b?: number) {
  return a == null || b == null || a === b
}

function matches(req: Request, snapshot: Row) {
  return (
    req.step === snapshot.step &&
    (!req.id || req.id === snapshot.id) &&
    sameVersion(req.entry.version, snapshot.version) &&
    (!req.artifact || !snapshot.artifact || req.artifact === snapshot.artifact) &&
    (!req.summary || !snapshot.summary || req.summary === snapshot.summary)
  )
}

export function decisionReport(
  t: Ticket,
  events: EventRow[],
  now: string,
): {
  decisionLog: DecisionEntry[]
  decisionStats: DecisionStats
} {
  const decisionLog: DecisionEntry[] = []
  const stats: DecisionStats = {
    autonomous: 0,
    human: 0,
    waitingSeconds: null,
    rework: 0,
    verified: 0,
    passed: 0,
    avoidable: null,
  }
  const seen = new Set<string>(),
    closed = new Set<string>(),
    replies = new Set<string>()
  const bots = new Map<string, DecisionEntry>()
  const snapshots = new Map<string, Row>()
  if (Array.isArray(t.decisions))
    for (const row of t.decisions) if (row?.replyRef) snapshots.set(row.replyRef, row)
  let pending: Request | undefined
  let invalidated = false
  // A hold is the first reply. Time deliberately deferred by the user is not response latency.
  function wait(req: Request, end: string) {
    const ms = Date.parse(end) - Date.parse(req.entry.at)
    if (!req.held && ms >= 0) stats.waitingSeconds = (stats.waitingSeconds ?? 0) + Math.trunc(ms / 1000)
  }
  for (const [ts, x] of events) {
    const { op, event } = x
    if (x.item != null && x.item !== t.item) continue
    if (event && seen.has(event)) continue
    if (event) seen.add(event)
    const at = Number.isFinite(Date.parse(ts)) ? ts : ''
    const version = Number.isSafeInteger(x.version) && x.version > 0 ? x.version : undefined
    const stamp = { at, ...(version ? { version } : {}) }
    if (['cancel', 'reopen', 'revise', 'paused', 'blocked'].includes(op)) {
      if (pending?.id) closed.add(pending.id)
      invalidated = true
      pending = undefined
    }
    if (op === 'authority') {
      const source =
        x.source === 'default'
          ? '恢复默认授权'
          : x.source === 'team'
            ? '恢复团队授权'
            : x.source === 'user'
              ? '用户明确授权'
              : '设置需求授权'
      const level = [0, 1, 2].includes(x.level) ? ' · ' + levelLabel(x.level) : ''
      decisionLog.push({
        ...stamp,
        role: '用户',
        kind: 'grant',
        title: source + level,
        ...(Array.isArray(x.scopes) ? { scopes: scopes.filter((k) => x.scopes.includes(k)) } : {}),
        reason: label(x.note, 320),
      })
    } else if (op === 'resolve-decision') {
      const role = label(field(x.role), 48)
      if (!field(event) || !role || !['auto', 'lead'].includes(x.kind)) continue
      const entry: DecisionEntry = {
        ...stamp,
        role,
        kind: x.kind,
        title:
          x.step && Object.hasOwn(LABELS, x.step)
            ? LABELS[x.step]
            : scopes.includes(x.category)
              ? scopeLabel(x.category)
              : '自主决策',
        reason: label(x.reason, 320),
        impact: label(x.impact, 320),
        plan: label(x.plan, 320),
        evidence: label(x.evidence, 320),
        outcome: 'pending',
      }
      bots.set(event, entry)
      decisionLog.push(entry)
      stats.autonomous++
    } else if (op === 'decision-result') {
      const entry = bots.get(x.decision)
      if (
        !entry ||
        entry.outcome !== 'pending' ||
        !sameVersion(version, entry.version) ||
        !['pass', 'fail', 'rework'].includes(x.outcome) ||
        !field(x.evidence)
      )
        continue
      entry.outcome = x.outcome
      entry.evidence = [entry.evidence, label(x.evidence, 320)].filter(Boolean).join(' · ')
      stats.verified++
      if (x.outcome === 'pass') stats.passed++
      if (x.outcome === 'rework') stats.rework++
    } else if (op === 'ruling') {
      decisionLog.push({
        ...stamp,
        role: LEAD,
        kind: 'lead',
        title: '修复方案裁定',
        plan: label(x.note, 320),
      })
      stats.autonomous++
    } else if (op === 'review' || steps.has(op)) {
      const step = op === 'review' ? x.step : steps.get(op)!
      const title = Object.hasOwn(LABELS, step) ? LABELS[step] : '请求用户决定'
      const entry: DecisionEntry = {
        ...stamp,
        kind: 'request',
        role: label(x.role) || LEAD,
        title,
        reason: label(x.note, 320),
        impact: label(x.impact),
        plan: label(x.change || x.artifact, 240),
      }
      const req: Request = {
        entry,
        step,
        id: field(x.request),
        artifact: field(x.artifact),
        summary: field(x.note),
      }
      // A low-risk change can be applied directly, or saved as a draft without opening a review.
      if (step === 'change' && ![...snapshots.values(), t.approval].some((a) => a && matches(req, a)))
        continue
      decisionLog.push(entry)
      pending = req
      invalidated = false
      if ((op === 'decision' || op === 'request-decision') && typeof x.avoidable === 'boolean')
        stats.avoidable = (stats.avoidable ?? 0) + Number(x.avoidable)
    } else if (op === 'answer') {
      const choice = choices.get(x.choice)
      const snapshot = snapshots.get(x.replyRef)
      if (
        !choice ||
        !field(x.request) ||
        x.verified === false ||
        closed.has(x.request) ||
        replies.has(x.replyRef)
      )
        continue
      if (snapshot && (snapshot.id !== x.request || (snapshot.choice && snapshot.choice !== x.choice)))
        continue
      // Older reviews store the generated id only on the ticket and the answer.
      // The scheduler permits a single open review, including a held request.
      const req = pending?.step ? pending : undefined
      if (
        req &&
        ((req.id && req.id !== x.request) ||
          !sameVersion(req.entry.version, version) ||
          (snapshot && !matches(req, snapshot)))
      )
        continue
      if (!req && (invalidated || (x.verified !== true && !snapshot))) continue
      if (x.replyRef) replies.add(x.replyRef)
      const held = x.choice === 'hold'
      if (!held) {
        closed.add(x.request)
        stats.human++
      }
      decisionLog.push({
        ...stamp,
        kind: 'human',
        role: '用户',
        title: req ? choice + ' · ' + req.entry.title : choice,
        reason: label(x.note, 320),
        ...(x.choice === 'revise' ? { outcome: 'rework' as const } : {}),
      })
      if (req) {
        wait(req, at)
        req.id = x.request
        req.held = held
        if (!held) pending = undefined
      }
    } else if (op === 'resume') {
      if (field(x.userDecision)) {
        decisionLog.push({
          ...stamp,
          kind: 'human',
          role: '用户',
          title: '确认恢复',
          reason: label(x.userDecision),
          plan: label(x.note),
        })
        stats.human++
        if (pending && !pending.step && sameVersion(pending.entry.version, version)) wait(pending, at)
      }
      pending = undefined
    }
  }
  if (
    pending &&
    t.stage === 'decision' &&
    sameVersion(pending.entry.version, t.version) &&
    (t.approval ? matches(pending, t.approval) : !pending.step)
  ) {
    pending.entry.outcome = 'pending'
    wait(pending, now)
  }
  // Pair in ledger order first. A clock correction must not create a positive wait.
  const time = (entry: DecisionEntry) => (entry.at ? Date.parse(entry.at) : -Infinity)
  decisionLog.sort((a, b) => time(a) - time(b))
  return { decisionLog, decisionStats: stats }
}
